import { describe, expect, it, beforeAll, afterAll } from 'vitest'
import { handleV1, listEndpoints } from '@/lib/api/v1'
import { ENDPOINTS } from '@/lib/docs/pages'
import { PLANS } from '@/lib/plans'
import { read } from '@/lib/db'
import { createToken } from '@/modules/tokens'
import { makeUser, makeWorkspace, startUpstream, testGateway, type Upstream } from '../helpers'
import { kv } from '@/lib/kv'

const call = async (token: string | null, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
  const res = await handleV1(new Request(`http://x/api/v1${path}`, { method, body: body ? JSON.stringify(body) : undefined, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers } }), path.split('?')[0]!.split('/').filter(Boolean))
  const text = await res.text()
  return { status: res.status, json: text ? JSON.parse(text) : null, headers: res.headers }
}

describe('management API v1', () => {
  let up: Upstream
  let token: string, readOnly: string, envId: string, otherEnv: string
  beforeAll(async () => {
    up = await startUpstream()
    const u = await makeUser()
    const w = await makeWorkspace({ id: u.id, displayName: 'U' })
    token = (await createToken(w.ws, { name: 'all', scopes: ['config:read', 'routes:write', 'clients:write', 'limits:write', 'logs:read', 'traffic:read', 'audit:read'] })).plaintext
    readOnly = (await createToken(w.ws, { name: 'ro', scopes: ['config:read'] })).plaintext
    envId = w.prod.env.id
    const u2 = await makeUser()
    otherEnv = (await makeWorkspace({ id: u2.id, displayName: 'V' })).prod.env.id
  })
  afterAll(async () => { await up.close() })

  it('requires a valid token and speaks problem+json', async () => {
    const r = await call(null, 'GET', `/environments/${envId}/routes`)
    expect(r.status).toBe(401)
    expect(r.headers.get('content-type')).toContain('application/problem+json')
    expect(r.json.request_id).toBeTruthy()
    expect((await call('pmt_AAAAAAAA_' + 'z'.repeat(32), 'GET', `/environments/${envId}/routes`)).status).toBe(401)
    expect((await call(null, 'GET', '/healthz')).json).toEqual({ status: 'ok' })
  })

  it('runs the create-route flow with etags, scopes, idempotency and cross-workspace isolation', async () => {
    const upstream = await call(token, 'POST', `/environments/${envId}/upstreams`, { name: 'u', base_url: up.url })
    expect(upstream.status).toBe(201)
    const route = await call(token, 'POST', `/environments/${envId}/routes`, { name: 'orders-read', path_pattern: '/v1/orders/*', methods: ['GET'], upstream_id: upstream.json.id, required_scopes: ['orders:read'] })
    expect(route.status).toBe(201)
    expect(route.json).toMatchObject({ etag: 'W/"1"', propagation: 'pending' })
    expect((await call(token, 'POST', `/environments/${envId}/routes`, { name: 'x', path_pattern: '/v1/orders/*', methods: ['GET'], upstream_id: upstream.json.id })).status).toBe(409)
    expect((await call(token, 'POST', `/environments/${envId}/routes`, { name: 'x', path_pattern: '/y', methods: ['GET'], upstream_id: upstream.json.id, bogus: 1 })).status).toBe(422)
    const put = (etag: string) => call(token, 'PUT', `/routes/${route.json.id}`, { name: 'orders-read', path_pattern: '/v1/orders/*', methods: ['GET'], upstream_id: upstream.json.id, timeout_ms: 1000 }, { 'if-match': etag })
    expect((await put('W/"1"')).status).toBe(200)
    expect((await put('W/"1"')).status).toBe(412)
    expect((await call(readOnly, 'GET', `/environments/${envId}/routes`)).status).toBe(200)
    expect((await call(readOnly, 'POST', `/environments/${envId}/routes`, {})).status).toBe(403)
    // another workspace's environment and resources are invisible
    expect((await call(token, 'GET', `/environments/${otherEnv}/routes`)).status).toBe(404)

    const idem = { 'idempotency-key': 'abc-123' }
    const c1 = await call(token, 'POST', `/environments/${envId}/clients`, { name: 'api-client', scopes: ['orders:read'] }, idem)
    const c2 = await call(token, 'POST', `/environments/${envId}/clients`, { name: 'api-client', scopes: ['orders:read'] }, idem)
    expect(c1.status).toBe(201); expect(c2.status).toBe(201)
    expect(c2.json.id).toBe(c1.json.id)
    expect(c2.headers.get('idempotent-replay')).toBe('true')
    expect((await call(token, 'POST', `/environments/${envId}/clients`, { name: 'other' }, idem)).status).toBe(422)

    const key = await call(token, 'POST', `/clients/${c1.json.id}/keys`, {})
    expect(key.json).toMatchObject({ shown_once: true })
    const gw = testGateway(); await gw.sync()
    const slug = (await read((t) => t.one<{ slug: string }>(`SELECT w.slug FROM environments e JOIN workspaces w ON w.id = e.workspace_id WHERE e.id = $1`, [envId])))!.slug
    expect((await gw.call(slug, 'production', '/v1/orders/1', { headers: { authorization: `Bearer ${key.json.key}` } })).res.status).toBe(200)
    // revoking through the API takes effect on the next snapshot
    expect((await call(token, 'DELETE', `/keys/${key.json.id}`)).status).toBe(204)
    await gw.sync()
    expect((await gw.call(slug, 'production', '/v1/orders/1', { headers: { authorization: `Bearer ${key.json.key}` } })).res.status).toBe(401)
    await gw.emitter.stop(); await gw.pool.close()

    // the token endpoint works with a fresh key
    const k2 = await call(token, 'POST', `/clients/${c1.json.id}/keys`, {})
    kv.reset()
    const t = await call(null, 'POST', '/oauth/token', { grant_type: 'client_credentials', scope: 'orders:read' }, { authorization: `Bearer ${k2.json.key}`, 'content-type': 'application/json' })
    expect(t.status).toBe(200)
    expect(t.json).toMatchObject({ token_type: 'Bearer', expires_in: 900 })
    expect((await call(token, 'GET', `/environments/${envId}/logs?limit=5`)).status).toBe(200)
    expect((await call(token, 'GET', `/environments/${envId}/logs?from=2020-01-01T00:00:00Z`)).status).toBe(400)
    expect((await call(token, 'GET', `/environments/${envId}/traffic/summary?range=1h`)).json.summary).toBeTruthy()
    expect((await call(token, 'GET', '/workspace/audit')).json.data.length).toBeGreaterThan(3)
    expect((await call(token, 'PATCH', '/nothing/here')).status).toBe(404)
    expect((await call(token, 'DELETE', `/environments/${envId}/routes`)).status).toBe(405)
  })

  it('documentation lists exactly the endpoints that exist', () => {
    const registered = new Set(listEndpoints().map((e) => `${e.method} ${e.pattern.replace(/\{\}/g, '{x}')}`))
    const documented = new Set(ENDPOINTS.map((e) => `${e.method} ${e.path.replace(/\{\w+\}/g, '{x}')}`))
    expect([...documented].filter((d) => !registered.has(d))).toEqual([])
    expect([...registered].filter((d) => !documented.has(d))).toEqual([])
  })

  it('public plan catalogue matches the database plans', async () => {
    const rows = await read((t) => t.rows(`SELECT * FROM plans ORDER BY sort`))
    expect(rows.map((r) => ({ id: r.id, priceCents: r.price_cents, limits: r.limits }))).toEqual(PLANS.map((p) => ({ id: p.id, priceCents: p.priceCents, limits: p.limits })))
  })
})
