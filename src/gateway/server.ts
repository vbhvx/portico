import http from 'node:http'
import { Readable } from 'node:stream'
import type { Gateway } from './handler'
import type { GatewayState } from './state'
import type { EventEmitter } from './events'

/** Adapts Node's http server to the fetch-style handler. Streams bodies in both directions. */
export function listenGateway(gw: Gateway, port: number, host = '0.0.0.0'): Promise<http.Server> {
  const server = http.createServer({ maxHeaderSize: 16 * 1024 }, async (nreq, nres) => {
    try {
      const headers = new Headers()
      for (const [k, v] of Object.entries(nreq.headers)) {
        if (v === undefined) continue
        if (Array.isArray(v)) v.forEach((x) => headers.append(k, x))
        else headers.set(k, v)
      }
      // A client can never choose its own peer address or smuggle gateway-internal headers.
      // Dot segments and encoded separators are refused on the raw target, before URL parsing can normalise them away.
      if (/(^|\/)\.\.?(\/|\?|$)|%2e|%2f|%5c|\\/i.test((nreq.url ?? '').split('?')[0]!)) throw new Error('bad path')
      const method = nreq.method ?? 'GET'
      const hasBody = method !== 'GET' && method !== 'HEAD'
      const req = new Request(`http://${nreq.headers.host ?? 'localhost'}${nreq.url ?? '/'}`, {
        method, headers, body: hasBody ? (Readable.toWeb(nreq) as unknown as ReadableStream) : undefined, duplex: 'half',
      } as RequestInit)
      const res = await gw.handle(req, nreq.socket.remoteAddress)
      nres.writeHead(res.status, [...res.headers.entries()].flatMap(([k, v]) => [k, v]))
      if (!res.body) return void nres.end()
      Readable.fromWeb(res.body as any).on('error', () => nres.destroy()).pipe(nres)
    } catch {
      if (!nres.headersSent) nres.writeHead(400, { 'content-type': 'application/json' })
      nres.end(JSON.stringify({ error: { code: 'bad_request', message: 'The request could not be understood.' } }))
    }
  })
  server.keepAliveTimeout = 90_000
  server.headersTimeout = 20_000
  return new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, host, () => resolve(server)) })
}

/** Private listener for liveness, readiness and Prometheus metrics. Not exposed on the public port. */
export function listenAdmin(gw: Gateway, state: GatewayState, emitter: EventEmitter, port: number, host = '127.0.0.1'): Promise<http.Server> {
  const server = http.createServer((req, res) => {
    if (req.url === '/__portico/healthz') { res.writeHead(200, { 'content-type': 'application/json' }); return void res.end('{"status":"ok"}') }
    if (req.url === '/__portico/readyz') {
      const ready = state.ready
      res.writeHead(ready ? 200 : 503, { 'content-type': 'application/json' })
      return void res.end(JSON.stringify({ ready, environments: state.envs.size, versions: state.appliedVersions() }))
    }
    if (req.url === '/__portico/metrics') {
      const lines = ['# TYPE portico_requests_total counter']
      for (const [k, n] of Object.entries(gw.metrics.requests)) {
        const [decision, reason] = k.split(':')
        lines.push(`portico_requests_total{decision="${decision}",reason="${reason}"} ${n}`)
      }
      lines.push('# TYPE portico_inflight_requests gauge', `portico_inflight_requests ${gw.metrics.inflight}`)
      lines.push('# TYPE portico_events_dropped_total counter', `portico_events_dropped_total ${emitter.dropped}`)
      lines.push('# TYPE portico_snapshot_age_seconds gauge', `portico_snapshot_age_seconds ${state.lastApplyAt ? Math.round((Date.now() - state.lastApplyAt) / 1000) : -1}`)
      for (const [id, v] of Object.entries(state.appliedVersions())) lines.push(`portico_snapshot_version{environment="${id}"} ${v}`)
      res.writeHead(200, { 'content-type': 'text/plain; version=0.0.4' })
      return void res.end(lines.join('\n') + '\n')
    }
    res.writeHead(404).end()
  })
  return new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, host, () => resolve(server)) })
}
