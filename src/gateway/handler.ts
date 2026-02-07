import { createHmac, randomUUID } from 'node:crypto'
import { BLOCK_REASONS, GATEWAY_ERRORS, type GatewayErrorCode } from '@/core/contract'
import { normalizePath } from '@/core/pattern'
import { newId } from '@/lib/ids'
import type { GatewayEvent, SnapshotRoute } from '@/core/types'
import { authenticate } from './authn'
import { CircuitBreaker } from './breaker'
import type { CounterStore } from './counters'
import type { EventEmitter } from './events'
import { cleanRequestHeaders, cleanResponseHeaders, UpstreamPool, upstreamUrl } from './proxy'
import { rulesFor } from './rules'
import { missingScopes } from '@/core/scopes'
import type { GatewayState } from './state'

export interface GatewayDeps {
  state: GatewayState
  counters: CounterStore
  emitter: EventEmitter
  pool: UpstreamPool
  keyPepper: string
  maxInflight?: number
  now?: () => number
}

export interface Metrics { requests: Record<string, number>; inflight: number }

/**
 * The data plane request pipeline:
 * address -> normalize -> route match -> authenticate -> authorize scope -> limits -> proxy -> event.
 * Every decision except the proxy itself is made from memory before any upstream I/O.
 */
export function createGateway(deps: GatewayDeps) {
  const breakers = new Map<string, CircuitBreaker>()
  const metrics: Metrics = { requests: {}, inflight: 0 }
  const now = deps.now ?? (() => Date.now())
  const maxInflight = deps.maxInflight ?? 2000

  const envelope = (code: GatewayErrorCode, requestId: string, extra: Record<string, string> = {}) => {
    const def = GATEWAY_ERRORS[code]
    const headers = new Headers({ 'content-type': 'application/json', 'x-request-id': requestId, 'cache-control': 'no-store', ...extra })
    if (def.status === 401) headers.set('www-authenticate', 'Bearer realm="portico"')
    return new Response(JSON.stringify({ error: { code, message: def.message, request_id: requestId } }), { status: def.status, headers })
  }

  const ipHash = (ip: string | undefined) => (ip ? createHmac('sha256', deps.keyPepper).update(`${new Date(now()).toISOString().slice(0, 10)}:${ip}`).digest('hex').slice(0, 16) : null)

  async function handle(req: Request, peerIp?: string): Promise<Response> {
    const t0 = performance.now()
    const requestId = randomUUID()
    const url = new URL(req.url)

    // ---- address: /w/<workspace>/<environment>/<path>
    const m = /^\/w\/([a-z0-9-]+)\/(production|staging)(\/.*)?$/.exec(url.pathname)
    const env = m ? deps.state.resolve(m[1]!, m[2]!) : undefined
    if (!m || !env) return envelope('route_not_found', requestId)
    const rawPath = m[3] ?? '/'

    const ev: GatewayEvent = {
      id: newId('evt'), ts: new Date(now()).toISOString(), request_id: requestId, environment_id: env.snapshot.environment.id, route_id: null, client_id: null,
      key_id: null, method: req.method, path_template: '(unmatched)', status: 0, decision: 'allowed', reason: null, detail: null, latency_ms: 0,
      upstream_ms: null, bytes_in: Number(req.headers.get('content-length') ?? 0) || 0, bytes_out: 0, ip_hash: ipHash(peerIp),
    }
    const finish = (res: Response, decision: GatewayEvent['decision'], reason: string | null, detail?: Record<string, unknown>) => {
      ev.status = res.status
      ev.decision = decision
      ev.reason = reason
      if (detail) ev.detail = detail
      ev.latency_ms = Math.max(0, Math.round(performance.now() - t0))
      ev.bytes_out = Number(res.headers.get('content-length') ?? 0) || 0
      deps.emitter.emit(ev)
      const key = `${decision}:${reason ?? 'ok'}`
      metrics.requests[key] = (metrics.requests[key] ?? 0) + 1
      return res
    }
    const deny = (code: GatewayErrorCode, extra: Record<string, string> = {}, detail?: Record<string, unknown>) => {
      const kind = BLOCK_REASONS.includes(code) ? 'blocked' : 'error'
      return finish(envelope(code, requestId, extra), kind, code, detail)
    }

    // ---- input hygiene
    if (url.pathname.length + url.search.length > 8192) return deny('bad_request', {}, { hint: 'url too long' })
    const path = normalizePath(rawPath)
    if (path === null) return deny('bad_request', {}, { hint: 'path rejected' })

    if (metrics.inflight >= maxInflight) return deny('gateway_overloaded', { 'retry-after': '1' })
    metrics.inflight++
    try {
      // ---- route match
      const hit = env.router.match(url.hostname, req.method, path)
      if (!hit) return deny('route_not_found')
      const route: SnapshotRoute = hit.route
      ev.route_id = route.id
      ev.path_template = route.pathPattern
      if (!route.enabled) return deny('route_disabled')

      const declared = Number(req.headers.get('content-length') ?? 0)
      if (declared > route.maxBodyBytes) return deny('body_too_large')

      // ---- authenticate
      const auth = authenticate(env, route, req.headers, deps.keyPepper, now())
      if (!auth.ok) {
        ev.client_id = auth.clientId ?? null
        ev.key_id = auth.keyId ?? null
        return deny(auth.code, {}, auth.detail)
      }
      ev.client_id = auth.client?.id ?? null
      ev.key_id = auth.keyId

      // ---- authorize
      const missing = missingScopes(route.requiredScopes, auth.scopes)
      if (missing.length) return deny('scope_missing', {}, { required: route.requiredScopes, had: auth.scopes, missing })

      // ---- limits
      const rateHeaders: Record<string, string> = {}
      if (auth.client) {
        const { rules, quotas } = rulesFor(env.snapshot, auth.client, route)
        const d = await deps.counters.take(rules, quotas, now())
        if (!d.ok) {
          return deny(d.reason, {
            'retry-after': String(d.retryAfterSeconds), 'x-ratelimit-limit': String(d.limit), 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(d.resetSeconds),
          }, { rule: d.rule, source: d.source })
        }
        rateHeaders['x-ratelimit-limit'] = String(d.limit)
        rateHeaders['x-ratelimit-remaining'] = String(d.remaining)
        rateHeaders['x-ratelimit-reset'] = String(d.resetSeconds)
      }

      // ---- proxy
      const upstream = env.snapshot.upstreams[route.upstreamId]
      if (!upstream) return deny('upstream_error', {}, { hint: 'upstream missing from snapshot' })
      const breaker = breakers.get(upstream.id) ?? breakers.set(upstream.id, new CircuitBreaker()).get(upstream.id)!
      if (!breaker.allow(now())) return deny('upstream_unavailable', { 'retry-after': '15' }, { upstream: upstream.name })

      const headers = cleanRequestHeaders(req.headers, route.forwardAuth)
      headers.set('x-request-id', requestId)
      if (auth.client) { headers.set('x-portico-client', auth.client.id); headers.set('x-portico-scopes', auth.scopes.join(' ')) }
      if (peerIp) headers.set('x-forwarded-for', peerIp)
      headers.set('x-forwarded-host', url.host)
      headers.set('x-forwarded-proto', url.protocol.replace(':', ''))

      const target = upstreamUrl(upstream.baseUrl, path, url.search, route.stripPrefix)
      const hasBody = !['GET', 'HEAD'].includes(req.method) && req.body
      let received = 0
      const body = hasBody
        ? req.body!.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
            transform(chunk, c) {
              received += chunk.byteLength
              if (received > route.maxBodyBytes) throw new Error('body_too_large')
              c.enqueue(chunk)
            },
          }))
        : null

      const u0 = performance.now()
      let up
      try {
        up = await deps.pool.request(upstream, target, { method: req.method, headers, body, timeoutMs: route.timeoutMs })
      } catch (e: any) {
        ev.upstream_ms = Math.round(performance.now() - u0)
        if (received > route.maxBodyBytes) return deny('body_too_large')
        const name = e?.name ?? ''
        const cause = e?.cause?.code ?? e?.code ?? ''
        if (name === 'TimeoutError' || name === 'AbortError' || cause === 'UND_ERR_CONNECT_TIMEOUT' || cause === 'UND_ERR_HEADERS_TIMEOUT') {
          breaker.failure(now())
          return deny('upstream_timeout', {}, { upstream: upstream.name })
        }
        breaker.failure(now())
        return deny('upstream_error', {}, { upstream: upstream.name, cause: String(cause || name).slice(0, 60) })
      }
      ev.upstream_ms = Math.round(performance.now() - u0)
      if (up.status === 502 || up.status === 503 || up.status === 504) breaker.failure(now()); else breaker.success()

      const out = cleanResponseHeaders(up.headers as unknown as Headers)
      out.set('x-request-id', requestId)
      for (const [k, v] of Object.entries(rateHeaders)) out.set(k, v)
      const res = new Response(['HEAD'].includes(req.method) || [204, 304].includes(up.status) ? null : (up.body as unknown as ReadableStream), { status: up.status, headers: out })
      // Upstream 4xx/5xx pass through untouched; 5xx is recorded as an error decision for the dashboards.
      return finish(res, up.status >= 500 ? 'error' : 'allowed', up.status >= 500 ? 'upstream_status' : null, up.status >= 500 ? { upstream_status: up.status } : undefined)
    } finally {
      metrics.inflight--
    }
  }

  return { handle, metrics, breakers }
}

export type Gateway = ReturnType<typeof createGateway>
