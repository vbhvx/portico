import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { read, tx } from '@/lib/db'
import { DomainError } from '@/lib/errors'
import { queryLogs, trafficSummary, topConsumers, trafficByRoute, liveCounters, getLog } from '@/modules/analytics'
import { createClient, exchangeKeyForToken, issueKey, revokeAllKeys, revokeKey, rotateKey, setClientStatus, updateClient } from '@/modules/config/clients'
import { setQuota, setRatePolicy, explainEffectiveLimit } from '@/modules/config/policies'
import { createRoute, deleteRoute, updateRoute } from '@/modules/config/routes'
import { createUpstream, deleteUpstream } from '@/modules/config/upstreams'
import { propagationFor, recordHeartbeat } from '@/modules/config/sync'
import { makeUser, makeWorkspace, startUpstream, testGateway, type Upstream } from '../helpers'
import type { EnvCtx } from '@/modules/workspaces'

const fails = async (p: Promise<unknown>, code: string) => { try { await p } catch (e) { expect((e as DomainError).code).toBe(code); return } throw new Error(`expected ${code}`) }

describe('control plane to gateway, end to end', () => {
  let up: Upstream
  let gw: ReturnType<typeof testGateway>
  let ctx: EnvCtx
  let slug: string
  let owner: Awaited<ReturnType<typeof makeUser>>
  let upstreamId: string
  let clientId: string
  let key: string


  beforeAll(async () => {
    up = await startUpstream()
    gw = testGateway()
    owner = await makeUser()
    const w = await makeWorkspace({ id: owner.id, displayName: 'Owner' }, 'team')
    ctx = w.prod
    slug = w.slug
    upstreamId = (await createUpstream(ctx, { name: 'orders-api', base_url: `${up.url}/base` })).id
    await createRoute(ctx, { name: 'orders-read', path_pattern: '/v1/orders/*', methods: ['GET'], upstream_id: upstreamId, strip_prefix: '/v1', required_scopes: ['orders:read'] })
    await createRoute(ctx, { name: 'orders-write', path_pattern: '/v1/orders', methods: ['POST'], upstream_id: upstreamId, required_scopes: ['orders:write'], auth_mode: 'key' })
    await createRoute(ctx, { name: 'public', path_pattern: '/public/ping', methods: ['GET'], upstream_id: upstreamId, auth_mode: 'none' })
    clientId = (await createClient(ctx, { name: 'mobile-app', scopes: ['orders:read'] })).id
    const k = await issueKey(ctx, clientId)
    key = k.plaintext

    await gw.sync()
  })
  afterAll(async () => { await gw.emitter.stop(); await gw.pool.close(); await up.close() })

  /** A client with its own key so rate-limit assertions in other tests do not interfere. */
  const fresh = async (name: string, scopes = ['orders:read']) => {
    const c = (await createClient(ctx, { name, scopes })).id
    const k = await issueKey(ctx, c)
    await gw.sync()
    return { clientId: c, key: k.plaintext }
  }
  const get = (path: string, headers: Record<string, string> = {}) => gw.call(slug, 'production', path, { headers })
  const auth = (k = key) => ({ authorization: `Bearer ${k}` })

  it('applies an allowed request: strips the prefix, base path and credentials, adds identity headers', async () => {
    const { res } = await get('/v1/orders/42?expand=items', auth())
    expect(res.status).toBe(200)
    expect(res.headers.get('x-upstream')).toBe('yes')
    expect(res.headers.get('x-ratelimit-limit')).toBeTruthy()
    const hit = up.hits.at(-1)!
    expect(hit.url).toBe('/base/orders/42?expand=items')
    expect(hit.headers.authorization).toBeUndefined()
    expect(hit.headers['x-portico-client']).toBe(clientId)
    expect(hit.headers['x-request-id']).toBe(res.headers.get('x-request-id'))
  })

  it('answers every denial with the JSON error contract', async () => {
    const cases: [string, Record<string, string>, number, string][] = [
      ['/v1/orders/1', {}, 401, 'credential_missing'],
      ['/v1/orders/1', auth('pk_live_ABCDEFGH_' + 'x'.repeat(32)), 401, 'credential_invalid'],
      ['/v1/orders/1', { authorization: 'Bearer garbage' }, 401, 'credential_invalid'],
      ['/nope', auth(), 404, 'route_not_found'],
    ]
    for (const [path, h, status, code] of cases) {
      const { res, json } = await get(path, h)
      expect(res.status, `${path} ${code}`).toBe(status)
      const body = await json()
      expect(body.error.code).toBe(code)
      expect(body.error.request_id).toBe(res.headers.get('x-request-id'))
      if (status === 401) expect(res.headers.get('www-authenticate')).toContain('Bearer')
    }
    const post = await gw.call(slug, 'production', '/v1/orders', { method: 'POST', body: '{}', headers: auth() })
    expect(post.res.status).toBe(403)
    expect((await post.json()).error.code).toBe('scope_missing')
    expect((await get('/v1/orders%2F..%2Fadmin', auth())).res.status).toBe(400)
    expect((await gw.call('nobody', 'production', '/x')).res.status).toBe(404)
  })

  it('lets the open route through without credentials', async () => {
    expect((await get('/public/ping')).res.status).toBe(200)
  })

  it('records scope detail for the 403 and a log record for every decision', async () => {
    await gw.flush()
    const blocked = await queryLogs(ctx.env.id, { reason: 'scope_missing' })
    expect(blocked.data[0]!.detail).toMatchObject({ required: ['orders:write'], had: ['orders:read'], missing: ['orders:write'] })
    expect(blocked.data[0]!.decision).toBe('blocked')
    expect(blocked.data[0]!.clientName).toBe('mobile-app')
    const all = await queryLogs(ctx.env.id, { limit: 100 })
    expect(all.data.length).toBeGreaterThanOrEqual(8)
    expect(JSON.stringify(all.data)).not.toContain(key.split('_')[3]) // the secret never reaches a log
    const one = await getLog(ctx.env.id, all.data[0]!.requestId)
    expect(one.id).toBe(all.data[0]!.id)
  })

  it('throttles with 429, Retry-After and X-RateLimit headers; the lowest limit wins', async () => {
    const routeId = (await read((t) => t.one<{ id: string }>(`SELECT id FROM routes WHERE environment_id = $1 AND name = 'orders-read'`, [ctx.env.id])))!.id
    await setRatePolicy(ctx, { scope: 'client_route', client_id: clientId, route_id: routeId, limit: 3, window_seconds: 60 })
    await setRatePolicy(ctx, { scope: 'client', client_id: clientId, limit: 1000, window_seconds: 60 })
    await gw.sync()
    const eff = await explainEffectiveLimit(ctx.env.id, clientId, routeId)
    expect(eff.effective).toMatchObject({ source: 'client_route', limit: 3 })
    const statuses: number[] = []
    let last: Response | null = null
    for (let i = 0; i < 5; i++) { const { res } = await get('/v1/orders/7', auth()); statuses.push(res.status); last = res }
    expect(statuses.filter((s) => s === 200).length).toBe(3)
    expect(statuses.slice(-2)).toEqual([429, 429])
    expect(Number(last!.headers.get('retry-after'))).toBeGreaterThan(0)
    expect(last!.headers.get('x-ratelimit-remaining')).toBe('0')
    expect((await (await get('/v1/orders/7', auth())).json())!.error.code).toBe('rate_limited')
    await gw.flush()
    const r = await queryLogs(ctx.env.id, { reason: 'rate_limited' })
    expect(r.data[0]!.detail).toMatchObject({ source: 'client_route' })
    const counters = await liveCounters(ctx.env.id)
    expect(counters.find((c) => c.kind === 'rate' && c.limit === 3)?.denied).toBeGreaterThan(0)
  })

  it('enforces quotas and reports quota_exceeded', async () => {
    const c2 = (await createClient(ctx, { name: 'quota-client', scopes: ['orders:read'] })).id
    const k2 = (await issueKey(ctx, c2)).plaintext
    await setQuota(ctx, { client_id: c2, period: 'day', max_requests: 2 })
    await gw.sync()
    const codes: number[] = []
    for (let i = 0; i < 4; i++) codes.push((await get('/v1/orders/1', auth(k2))).res.status)
    expect(codes).toEqual([200, 200, 429, 429])
    const body = await (await get('/v1/orders/1', auth(k2))).json()
    expect(body.error.code).toBe('quota_exceeded')
  })

  it('exchanges a key for a short-lived token and honours scope narrowing', async () => {
    const { key } = await fresh('token-exchange', ['orders:read', 'orders:write'])
    const t = await exchangeKeyForToken(key, 'orders:read')
    expect(t.expires_in).toBe(900)
    expect((await get('/v1/orders/9', { authorization: `Bearer ${t.access_token}` })).res.status).toBe(200)
    await fails(exchangeKeyForToken(key, 'billing:read'), 'VALIDATION')
    await fails(exchangeKeyForToken('pk_live_ABCDEFGH_' + 'y'.repeat(32)), 'UNAUTHENTICATED')
    // a token only works where tokens are accepted
    expect((await gw.call(slug, 'production', '/v1/orders', { method: 'POST', body: '{}', headers: { authorization: `Bearer ${t.access_token}` } })).res.status).toBe(401)
  })

  it('rotates with an overlap window, then the old key stops at the end of it; revocation is immediate', async () => {
    const c = (await createClient(ctx, { name: 'rotating', scopes: ['orders:read'] })).id
    const k1 = await issueKey(ctx, c)
    await gw.sync()
    expect((await get('/v1/orders/1', auth(k1.plaintext))).res.status).toBe(200)
    const k2 = await rotateKey(ctx, k1.id, 15)
    await fails(rotateKey(ctx, k1.id, 15), 'CONFLICT') // already rotating
    await gw.sync()
    expect((await get('/v1/orders/1', auth(k1.plaintext))).res.status).toBe(200)
    expect((await get('/v1/orders/1', auth(k2.plaintext))).res.status).toBe(200)
    // after the overlap the gateway rejects the old key by time alone, even before a new snapshot is built
    const later = testGateway({ now: () => Date.now() + 16 * 60_000 })
    await later.sync()
    expect((await later.call(slug, 'production', '/v1/orders/1', { headers: auth(k1.plaintext) })).res.status).toBe(401)
    expect((await later.call(slug, 'production', '/v1/orders/1', { headers: auth(k2.plaintext) })).res.status).toBe(200)
    await later.emitter.stop(); await later.pool.close()
    await revokeKey(ctx, k2.id)
    await gw.sync()
    const denied = await get('/v1/orders/1', auth(k2.plaintext))
    expect(denied.res.status).toBe(401)
    expect((await denied.json()).error.code).toBe('credential_revoked')
  })

  it('stops tokens when their key is revoked, and when the client is suspended', async () => {
    const c = (await createClient(ctx, { name: 'token-client', scopes: ['orders:read'] })).id
    const k = await issueKey(ctx, c)
    const t = await exchangeKeyForToken(k.plaintext)
    await gw.sync()
    expect((await get('/v1/orders/1', { authorization: `Bearer ${t.access_token}` })).res.status).toBe(200)
    await setClientStatus(ctx, c, 'suspended')
    await gw.sync()
    const s = await get('/v1/orders/1', auth(k.plaintext))
    expect(s.res.status).toBe(403)
    expect((await s.json()).error.code).toBe('client_suspended')
    expect((await get('/v1/orders/1', { authorization: `Bearer ${t.access_token}` })).res.status).toBe(403)
    await setClientStatus(ctx, c, 'active')
    await revokeKey(ctx, k.id)
    await gw.sync()
    expect((await get('/v1/orders/1', { authorization: `Bearer ${t.access_token}` })).res.status).toBe(401)
    await fails(exchangeKeyForToken(k.plaintext), 'UNAUTHENTICATED')
  })

  it('maps upstream failures to 5xx envelopes and passes upstream errors through untouched', async () => {
    const { key: k418 } = await fresh('teapot')
    up.status = 418
    const teapot = await get('/v1/orders/1', auth(k418))
    expect(teapot.res.status).toBe(418)
    up.status = 200
    const dead = (await createUpstream(ctx, { name: 'dead', base_url: 'http://127.0.0.1:9' })).id
    await createRoute(ctx, { name: 'dead-route', path_pattern: '/dead/*', methods: ['GET'], upstream_id: dead, auth_mode: 'none' })
    await gw.sync()
    const r = await get('/dead/x')
    expect(r.res.status).toBe(502)
    expect((await r.json()).error.code).toBe('upstream_error')
    up.delayMs = 400
    await createRoute(ctx, { name: 'slow-route', path_pattern: '/slow/*', methods: ['GET'], upstream_id: upstreamId, auth_mode: 'none', timeout_ms: 100 })
    await gw.sync()
    const slow = await get('/slow/x')
    expect(slow.res.status).toBe(504)
    up.delayMs = 0
  })

  it('opens the circuit after repeated upstream failures', async () => {
    const dead = (await read((t) => t.one<{ id: string }>(`SELECT id FROM upstreams WHERE environment_id = $1 AND name = 'dead'`, [ctx.env.id])))!.id
    expect(dead).toBeTruthy()
    for (let i = 0; i < 6; i++) await get('/dead/x')
    const r = await get('/dead/x')
    expect(r.res.status).toBe(503)
    expect((await r.json()).error.code).toBe('upstream_unavailable')
  })

  it('sheds load when too many requests are in flight', async () => {
    const { key: kShed } = await fresh('shedding')
    const small = testGateway({ maxInflight: 1 })
    await small.sync()
    up.delayMs = 150
    const [a, b] = await Promise.all([
      small.call(slug, 'production', '/v1/orders/1', { headers: auth(kShed) }),
      small.call(slug, 'production', '/v1/orders/1', { headers: auth(kShed) }),
    ])
    up.delayMs = 0
    expect([a.res.status, b.res.status].sort()).toEqual([200, 503])
    await small.emitter.stop(); await small.pool.close()
  })

  it('rejects a snapshot with a bad signature or an old version and keeps serving the last good one', async () => {
    const row = (await read((t) => t.one<any>(`SELECT * FROM config_versions WHERE environment_id = $1 ORDER BY version DESC LIMIT 1`, [ctx.env.id])))!
    const fresh = testGateway()
    const item = { environment_id: row.environment_id, version: Number(row.version), snapshot: row.snapshot, checksum: row.checksum, signature: 'f'.repeat(64) }
    expect(fresh.state.apply(item)).toEqual({ applied: false, reason: 'bad_signature' })
    await fresh.sync()
    expect(fresh.state.apply({ ...item, signature: 'f'.repeat(64) }).applied).toBe(false)
    const tampered = { ...item, snapshot: { ...row.snapshot, routes: [] } }
    expect(fresh.state.apply(tampered).applied).toBe(false)
    expect(fresh.state.resolve(slug, 'production')).toBeTruthy()
    await fresh.emitter.stop(); await fresh.pool.close()
  })

  it('computes traffic analytics from the log', async () => {
    await gw.flush()
    const s = await trafficSummary(ctx.env.id, '1h')
    expect(s.total).toBeGreaterThan(20)
    expect(s.blocked).toBeGreaterThan(0)
    expect(s.p99).toBeGreaterThanOrEqual(s.p50)
    expect(s.reasons.map((r) => r.reason)).toContain('rate_limited')
    const top = await topConsumers(ctx.env.id, '1h')
    expect(top[0]!.name).toBe('mobile-app')
    expect((await trafficByRoute(ctx.env.id, '1h')).some((r) => r.name === 'orders-read')).toBe(true)
  })

  it('shows propagation state from gateway heartbeats', async () => {
    expect((await propagationFor(ctx.env.id)).state).toBe('none')
    const v = (await read((t) => t.one<any>(`SELECT config_version FROM environments WHERE id = $1`, [ctx.env.id])))!.config_version
    await recordHeartbeat({ node_id: 'gwn_testnode1', name: 'test', applied: { [ctx.env.id]: Number(v) - 1 }, dropped_events: 0 })
    expect((await propagationFor(ctx.env.id)).state).toBe('pending')
    await recordHeartbeat({ node_id: 'gwn_testnode1', name: 'test', applied: { [ctx.env.id]: Number(v) }, dropped_events: 0 })
    expect(await propagationFor(ctx.env.id)).toMatchObject({ state: 'applied', applied: 1, total: 1 })
    await tx((t) => t.query(`DELETE FROM gateway_nodes WHERE id = 'gwn_testnode1'`))
  })

  it('enforces route rules: overlap conflicts, stale etags, in-use upstreams, bad patterns', async () => {
    await fails(createRoute(ctx, { name: 'dup', path_pattern: '/v1/orders/*', methods: ['GET'], upstream_id: upstreamId }), 'CONFLICT')
    await fails(createRoute(ctx, { name: 'bad', path_pattern: '/v1//x', methods: ['GET'], upstream_id: upstreamId }), 'VALIDATION')
    await fails(createRoute(ctx, { name: 'bad2', path_pattern: '/a', methods: [], upstream_id: upstreamId }), 'VALIDATION')
    await fails(createRoute(ctx, { name: 'bad3', path_pattern: '/a', methods: ['GET'], upstream_id: 'up_other' }), 'VALIDATION')
    await fails(deleteUpstream(ctx, upstreamId), 'UPSTREAM_IN_USE')
    const created = await createRoute(ctx, { name: 'etag-route', path_pattern: '/etag', methods: ['GET'], upstream_id: upstreamId })
    const body = { name: 'etag-route', path_pattern: '/etag', methods: ['GET'], upstream_id: upstreamId, timeout_ms: 2000 }
    const ok = await updateRoute(ctx, created.id, body, created.etag)
    expect(ok.etag).not.toBe(created.etag)
    await fails(updateRoute(ctx, created.id, body, created.etag), 'STALE_ETAG')
    await deleteRoute(ctx, created.id)
  })

  it('writes an audit entry for every configuration change', async () => {
    const actions = (await read((t) => t.rows<{ action: string }>(`SELECT DISTINCT action FROM audit_logs WHERE workspace_id = $1`, [ctx.workspace.id]))).map((r) => r.action)
    for (const a of ['upstream.created', 'route.created', 'route.updated', 'route.deleted', 'client.created', 'key.created', 'key.rotated', 'key.revoked', 'limit.created', 'quota.created', 'client.suspended']) expect(actions, a).toContain(a)
    const audit = await read((t) => t.one<any>(`SELECT * FROM audit_logs WHERE workspace_id = $1 AND action = 'key.created' LIMIT 1`, [ctx.workspace.id]))
    expect(JSON.stringify(audit)).not.toContain(key)
  })

  it('refuses to create clients or keys before the email is verified', async () => {
    const u = await makeUser({ verified: false })
    const w = await makeWorkspace({ id: u.id, displayName: 'U' })
    await fails(createClient(w.prod, { name: 'nope' }), 'EMAIL_NOT_VERIFIED')
  })

  it('enforces plan limits with a 402-class error', async () => {
    const u = await makeUser()
    const w = await makeWorkspace({ id: u.id, displayName: 'U' }, 'free')
    const upi = (await createUpstream(w.prod, { name: 'u', base_url: up.url })).id
    for (let i = 0; i < 3; i++) await createRoute(w.prod, { name: `r${i}`, path_pattern: `/r${i}`, methods: ['GET'], upstream_id: upi })
    await fails(createRoute(w.prod, { name: 'r4', path_pattern: '/r4', methods: ['GET'], upstream_id: upi }), 'PLAN_LIMIT_EXCEEDED')
    for (let i = 0; i < 5; i++) await createClient(w.prod, { name: `c${i}` })
    await fails(createClient(w.staging, { name: 'c6' }), 'PLAN_LIMIT_EXCEEDED')
  })

  it('validates upstream URLs against SSRF when private upstreams are not allowed', async () => {
    const prev = process.env.ALLOW_PRIVATE_UPSTREAMS
    // env() caches, so exercise the validator directly
    const { assertSafeUpstreamUrl } = await import('@/gateway/ssrf')
    await expect(assertSafeUpstreamUrl('http://169.254.169.254/', false)).rejects.toThrow()
    process.env.ALLOW_PRIVATE_UPSTREAMS = prev
  })

  it('revokes every key at once on request', async () => {
    const c = (await createClient(ctx, { name: 'panic-client' })).id
    const k = await issueKey(ctx, c)
    await gw.sync()
    expect((await get('/v1/orders/1', auth(k.plaintext))).res.status).not.toBe(401)
    const r = await revokeAllKeys(ctx)
    expect(r.revoked).toBeGreaterThan(0)
    await gw.sync()
    expect((await get('/v1/orders/1', auth(k.plaintext))).res.status).toBe(401)
    await fails(updateClient(ctx, 'cl_missing', { name: 'x' }), 'NOT_FOUND')
  })
})

