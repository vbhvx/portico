import { createHash } from 'node:crypto'
import { read, tx as run } from '@/lib/db'
import { DomainError } from '@/lib/errors'
import { listAudit } from '@/modules/audit'
import { queryLogs, topConsumers, trafficByRoute, trafficSummary, RANGES, type RangeKey } from '@/modules/analytics'
import { createClient, exchangeKeyForToken, getClient, issueKey, listClients, listKeys, revokeKey, rotateKey, setClientStatus, updateClient } from '@/modules/config/clients'
import { deleteQuota, deleteRatePolicy, listQuotas, listRatePolicies, setQuota, setRatePolicy } from '@/modules/config/policies'
import { createRoute, deleteRoute, getRoute, listRoutes, setRouteEnabled, updateRoute } from '@/modules/config/routes'
import { propagationFor } from '@/modules/config/sync'
import { createUpstream, deleteUpstream, listUpstreams, updateUpstream } from '@/modules/config/upstreams'
import { authenticateToken } from '@/modules/tokens'
import { resolveEnv, type EnvCtx, type WsCtx } from '@/modules/workspaces'
import { assertCan } from '@/modules/workspaces/rbac'
import { sendTest } from '@/modules/tester'
import { ok, problemResponse, requestIdOf } from './problem'

/**
 * Management API v1. Bearer management tokens only (no ambient cookie credentials, so no CSRF surface).
 * Resource ids in the path are checked against the environment they belong to, and that environment against the token's workspace.
 */
interface Call {
  req: Request
  ws: WsCtx
  params: Record<string, string>
  query: URLSearchParams
  body: () => Promise<any>
  requestId: string
}
type Handler = (c: Call) => Promise<Response>

const routes: { method: string; re: RegExp; keys: string[]; auth: boolean; h: Handler }[] = []
function add(method: string, pattern: string, h: Handler, auth = true) {
  const keys: string[] = []
  const re = new RegExp('^' + pattern.replace(/\{(\w+)\}/g, (_m, k) => { keys.push(k); return '([^/]+)' }) + '$')
  routes.push({ method, re, keys, auth, h })
}

const envOf = async (c: Call, envId: string): Promise<EnvCtx> => {
  const row = await read((t) => t.one<{ name: string }>(`SELECT name FROM environments WHERE id = $1 AND workspace_id = $2`, [envId, c.ws.workspace.id]))
  if (!row) throw new DomainError('NOT_FOUND', 'Environment not found.')
  return resolveEnv(c.ws, row.name)
}

/** Resolves the environment that owns a child resource, scoped to the token's workspace. */
const envOfResource = async (c: Call, table: 'routes' | 'upstreams' | 'clients' | 'api_keys', id: string): Promise<EnvCtx> => {
  const sql = table === 'api_keys'
    ? `SELECT e.name FROM api_keys k JOIN clients c ON c.id = k.client_id JOIN environments e ON e.id = c.environment_id WHERE k.id = $1 AND e.workspace_id = $2`
    : `SELECT e.name FROM ${table} t JOIN environments e ON e.id = t.environment_id WHERE t.id = $1 AND e.workspace_id = $2`
  const row = await read((t) => t.one<{ name: string }>(sql, [id, c.ws.workspace.id]))
  if (!row) throw new DomainError('NOT_FOUND', 'Not found.')
  return resolveEnv(c.ws, row.name)
}

const page = <T>(rows: T[], c: Call) => {
  const limit = Math.min(Math.max(Number(c.query.get('limit') ?? 50), 1), 200)
  const start = Math.max(Number(c.query.get('cursor') ?? 0) || 0, 0)
  const data = rows.slice(start, start + limit)
  return { data, next_cursor: start + limit < rows.length ? String(start + limit) : null }
}

const snake = (o: Record<string, any>) => o

add('GET', '/healthz', async (c) => { await read((t) => t.one('SELECT 1')); return ok({ status: 'ok' }, c.requestId) }, false)

add('POST', '/oauth/token', async (c) => {
  const ct = c.req.headers.get('content-type') ?? ''
  const b = ct.includes('json') ? await c.body() : Object.fromEntries(new URLSearchParams(await c.req.text()))
  if ((b.grant_type ?? 'client_credentials') !== 'client_credentials') throw new DomainError('VALIDATION', 'unsupported_grant_type')
  const m = /^Bearer\s+(\S+)$/i.exec(c.req.headers.get('authorization') ?? '')
  const secret = m?.[1] ?? b.client_secret
  if (!secret) throw new DomainError('UNAUTHENTICATED', 'invalid_client')
  const ip = c.req.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  return ok(await exchangeKeyForToken(String(secret), b.scope ? String(b.scope) : undefined, ip), c.requestId)
}, false)

// ---- upstreams
add('GET', '/environments/{env}/upstreams', async (c) => { const e = await envOf(c, c.params.env!); assertCan(e, 'config.read'); return ok(page(await listUpstreams(e.env.id), c), c.requestId) })
add('POST', '/environments/{env}/upstreams', async (c) => { const e = await envOf(c, c.params.env!); return ok(await createUpstream(e, await c.body()), c.requestId, 201) })
add('PATCH', '/upstreams/{id}', async (c) => ok(await updateUpstream(await envOfResource(c, 'upstreams', c.params.id!), c.params.id!, await c.body()), c.requestId))
add('DELETE', '/upstreams/{id}', async (c) => { await deleteUpstream(await envOfResource(c, 'upstreams', c.params.id!), c.params.id!); return new Response(null, { status: 204, headers: { 'x-request-id': c.requestId } }) })

// ---- routes
add('GET', '/environments/{env}/routes', async (c) => { const e = await envOf(c, c.params.env!); assertCan(e, 'config.read'); return ok(page(await listRoutes(e.env.id), c), c.requestId) })
add('POST', '/environments/{env}/routes', async (c) => {
  const e = await envOf(c, c.params.env!)
  const r = await createRoute(e, await c.body())
  const p = await propagationFor(e.env.id)
  return ok({ id: r.id, etag: r.etag, config_version: r.config_version, propagation: p.state === 'applied' ? 'applied' : 'pending' }, c.requestId, 201, { etag: r.etag })
})
add('GET', '/routes/{id}', async (c) => { const e = await envOfResource(c, 'routes', c.params.id!); assertCan(e, 'config.read'); const r = await getRoute(e.env.id, c.params.id!); return ok(r, c.requestId, 200, { etag: r.etag }) })
const putRoute: Handler = async (c) => {
  const e = await envOfResource(c, 'routes', c.params.id!)
  const r = await updateRoute(e, c.params.id!, await c.body(), c.req.headers.get('if-match'))
  return ok(r, c.requestId, 200, { etag: r.etag })
}
add('PUT', '/routes/{id}', putRoute)
add('PATCH', '/routes/{id}', putRoute)
add('DELETE', '/routes/{id}', async (c) => { await deleteRoute(await envOfResource(c, 'routes', c.params.id!), c.params.id!); return new Response(null, { status: 204, headers: { 'x-request-id': c.requestId } }) })
add('POST', '/routes/{id}/enable', async (c) => ok(await setRouteEnabled(await envOfResource(c, 'routes', c.params.id!), c.params.id!, true), c.requestId))
add('POST', '/routes/{id}/disable', async (c) => ok(await setRouteEnabled(await envOfResource(c, 'routes', c.params.id!), c.params.id!, false), c.requestId))
add('POST', '/routes/{id}/test', async (c) => {
  const e = await envOfResource(c, 'routes', c.params.id!)
  const b = await c.body()
  const r = await getRoute(e.env.id, c.params.id!)
  const res = await sendTest(e, { method: b.method ?? r.methods[0], path: b.path ?? r.pathPattern.replace(/\{[a-z0-9_]+\}/g, '1').replace(/\*$/, ''), credential: b.credential ?? null, body: b.body ?? null })
  return ok(res, c.requestId, res.reachable ? 200 : 502)
})

// ---- clients and keys
add('GET', '/environments/{env}/clients', async (c) => { const e = await envOf(c, c.params.env!); assertCan(e, 'config.read'); return ok(page(await listClients(e.env.id), c), c.requestId) })

/** Create endpoints honour Idempotency-Key: the same key and body replays the stored response, a different body is a 422. */
async function idempotent(c: Call, scope: string, status: number, fn: () => Promise<unknown>): Promise<Response> {
  const key = c.req.headers.get('idempotency-key')
  if (!key) return ok(await fn(), c.requestId, status)
  if (key.length > 100) throw new DomainError('VALIDATION', 'Idempotency-Key is too long.')
  const hash = createHash('sha256').update(scope + JSON.stringify(await c.body().catch(() => ({})))).digest('hex')
  const prior = await read((t) => t.one<any>(`SELECT * FROM idempotency_keys WHERE workspace_id = $1 AND key = $2 AND created_at > now() - interval '24 hours'`, [c.ws.workspace.id, key]))
  if (prior) {
    if (prior.request_hash !== hash) throw new DomainError('VALIDATION', 'This Idempotency-Key was used with a different request.')
    return ok(prior.response, c.requestId, prior.status, { 'idempotent-replay': 'true' })
  }
  const out = await fn()
  await run((t) => t.query(`INSERT INTO idempotency_keys (workspace_id, key, request_hash, status, response) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (workspace_id, key) DO NOTHING`, [c.ws.workspace.id, key, hash, status, JSON.stringify(out)]))
  return ok(out, c.requestId, status)
}

add('POST', '/environments/{env}/clients', async (c) => { const e = await envOf(c, c.params.env!); return idempotent(c, `client:${e.env.id}`, 201, async () => createClient(e, await c.body())) })
add('GET', '/clients/{id}', async (c) => { const e = await envOfResource(c, 'clients', c.params.id!); assertCan(e, 'config.read'); return ok({ ...(await getClient(e.env.id, c.params.id!)), keys: await listKeys(e.env.id, c.params.id!) }, c.requestId) })
add('PATCH', '/clients/{id}', async (c) => {
  const e = await envOfResource(c, 'clients', c.params.id!)
  const b = await c.body()
  if (b?.status && !b.name) return ok(await setClientStatus(e, c.params.id!, b.status), c.requestId)
  return ok(await updateClient(e, c.params.id!, b), c.requestId)
})
add('POST', '/clients/{id}/keys', async (c) => {
  const e = await envOfResource(c, 'clients', c.params.id!)
  return idempotent(c, `key:${c.params.id}`, 201, async () => {
    const b = await c.body().catch(() => ({}))
    const k = await issueKey(e, c.params.id!, { label: b?.label })
    return { id: k.id, key: k.plaintext, prefix: k.prefix, last4: k.last4, shown_once: true, config_version: k.config_version }
  })
})
add('POST', '/keys/{id}/rotate', async (c) => {
  const e = await envOfResource(c, 'api_keys', c.params.id!)
  const b = await c.body().catch(() => ({}))
  const k = await rotateKey(e, c.params.id!, b?.grace_minutes ?? 15)
  return ok({ id: k.id, key: k.plaintext, prefix: k.prefix, last4: k.last4, shown_once: true, config_version: k.config_version }, c.requestId, 201)
})
add('DELETE', '/keys/{id}', async (c) => { await revokeKey(await envOfResource(c, 'api_keys', c.params.id!), c.params.id!); return new Response(null, { status: 204, headers: { 'x-request-id': c.requestId } }) })

// ---- limits
add('GET', '/environments/{env}/limits', async (c) => { const e = await envOf(c, c.params.env!); assertCan(e, 'config.read'); return ok({ rate: await listRatePolicies(e.env.id), quota: await listQuotas(e.env.id) }, c.requestId) })
add('PUT', '/environments/{env}/limits', async (c) => {
  const e = await envOf(c, c.params.env!)
  const b = await c.body()
  if (b?.type === 'quota') return ok(await setQuota(e, b), c.requestId)
  return ok(await setRatePolicy(e, b), c.requestId)
})
add('DELETE', '/environments/{env}/limits/{id}', async (c) => {
  const e = await envOf(c, c.params.env!)
  if (c.params.id!.startsWith('pol_')) {
    const isQuota = await read((t) => t.one(`SELECT 1 FROM quota_policies WHERE id = $1 AND environment_id = $2`, [c.params.id, e.env.id]))
    if (isQuota) await deleteQuota(e, c.params.id!); else await deleteRatePolicy(e, c.params.id!)
  }
  return new Response(null, { status: 204, headers: { 'x-request-id': c.requestId } })
})

// ---- logs, traffic, audit
add('GET', '/environments/{env}/logs', async (c) => {
  const e = await envOf(c, c.params.env!)
  assertCan(e, 'logs.read')
  const q = c.query
  const date = (k: string) => { const v = q.get(k); if (!v) return undefined; const d = new Date(v); if (isNaN(d.getTime())) throw new DomainError('VALIDATION', `${k} must be an RFC 3339 timestamp.`); return d }
  const r = await queryLogs(e.env.id, {
    from: date('from'), to: date('to'), clientId: q.get('client_id') ?? undefined, routeId: q.get('route_id') ?? undefined, status: q.get('status') ? Number(q.get('status')) : undefined,
    decision: (q.get('decision') as any) ?? undefined, reason: q.get('reason') ?? undefined, q: q.get('q') ?? undefined, limit: Number(q.get('limit') ?? 50), cursor: q.get('cursor'),
  })
  return ok({ data: r.data, next_cursor: r.nextCursor }, c.requestId)
})
const rangeOf = (c: Call): RangeKey => { const r = c.query.get('range') ?? '1h'; if (!(r in RANGES)) throw new DomainError('VALIDATION', `range must be one of ${Object.keys(RANGES).join(', ')}`); return r as RangeKey }
add('GET', '/environments/{env}/traffic/summary', async (c) => { const e = await envOf(c, c.params.env!); assertCan(e, 'traffic.read'); return ok({ summary: await trafficSummary(e.env.id, rangeOf(c)), by_route: await trafficByRoute(e.env.id, rangeOf(c)) }, c.requestId) })
add('GET', '/environments/{env}/traffic/consumers', async (c) => { const e = await envOf(c, c.params.env!); assertCan(e, 'traffic.read'); return ok({ data: await topConsumers(e.env.id, rangeOf(c), Number(c.query.get('limit') ?? 10)) }, c.requestId) })
add('GET', '/workspace/audit', async (c) => {
  assertCan({ ...c.ws }, 'audit.read')
  const rows = await listAudit(c.ws.workspace.id, { action: c.query.get('action') ?? undefined, limit: Number(c.query.get('limit') ?? 100) })
  return ok({ data: rows.map((r) => snake({ id: r.id, action: r.action, target_type: r.targetType, target_id: r.targetId, diff: r.diff, actor: r.actor, created_at: r.createdAt })) }, c.requestId)
})

export async function handleV1(req: Request, segments: string[]): Promise<Response> {
  const requestId = requestIdOf(req)
  try {
    const path = '/' + segments.join('/')
    const url = new URL(req.url)
    const candidates = routes.filter((r) => r.re.test(path))
    if (!candidates.length) throw new DomainError('NOT_FOUND', 'No such endpoint.')
    const r = candidates.find((x) => x.method === req.method)
    if (!r) return new Response(JSON.stringify({ type: 'about:blank', title: 'Method not allowed', status: 405, code: 'METHOD_NOT_ALLOWED', request_id: requestId }), { status: 405, headers: { 'content-type': 'application/problem+json', allow: [...new Set(candidates.map((x) => x.method))].join(', '), 'x-request-id': requestId } })
    const m = r.re.exec(path)!
    const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1]!)]))
    let ws: WsCtx | null = null
    if (r.auth) {
      const h = /^Bearer\s+(\S+)$/i.exec(req.headers.get('authorization') ?? '')
      if (!h) throw new DomainError('UNAUTHENTICATED', 'Send a management token as "Authorization: Bearer pmt_...".')
      ws = await authenticateToken(h[1]!, req.headers.get('x-forwarded-for')?.split(',')[0]?.trim())
    }
    let parsed: Promise<any> | null = null
    const body = () => (parsed ??= req.text().then((t) => { try { return t ? JSON.parse(t) : {} } catch { throw new DomainError('VALIDATION', 'The body must be valid JSON.') } }))
    const res = await r.h({ req, ws: ws as WsCtx, params, query: url.searchParams, body, requestId })
    return res
  } catch (e) {
    return problemResponse(e, requestId)
  }
}


/** Registered endpoints, so the docs and a test can check they describe what exists. */
export const listEndpoints = () => routes.map((r) => ({ method: r.method, pattern: r.re.source.replace(/\(\[\^\/\]\+\)/g, '{}').replace(/^\^|\$$/g, '').replace(/\\\//g, '/') }))
