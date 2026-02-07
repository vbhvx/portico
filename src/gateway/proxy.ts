import { Agent, fetch as undiciFetch } from 'undici'
import { guardedLookup } from './ssrf'
import type { SnapshotUpstream } from '@/core/types'

const HOP = new Set(['connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade', 'host', 'content-length'])

export function cleanRequestHeaders(src: Headers, forwardAuth: boolean): Headers {
  const out = new Headers()
  const extra = new Set((src.get('connection') ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean))
  src.forEach((v, k) => {
    const key = k.toLowerCase()
    if (HOP.has(key) || extra.has(key)) return
    if (key.startsWith('x-portico-') || key === 'x-api-key' || key === 'x-forwarded-for' || key === 'x-forwarded-host' || key === 'x-forwarded-proto') return
    if (key === 'authorization' && !forwardAuth) return
    out.append(k, v)
  })
  out.set('accept-encoding', 'identity')
  return out
}

export function cleanResponseHeaders(src: Headers): Headers {
  const out = new Headers()
  const extra = new Set((src.get('connection') ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean))
  const decoded = src.has('content-encoding')
  src.forEach((v, k) => {
    const key = k.toLowerCase()
    if ((HOP.has(key) && key !== 'content-length') || extra.has(key)) return
    if (decoded && (key === 'content-encoding' || key === 'content-length')) return
    out.append(k, v)
  })
  return out
}

/** Build the upstream URL: base path + (route path minus strip prefix) + original query. */
export function upstreamUrl(baseUrl: string, path: string, search: string, stripPrefix: string | null): URL {
  let p = path
  if (stripPrefix && stripPrefix !== '/') {
    const sp = stripPrefix.replace(/\/$/, '')
    if (p === sp) p = '/'
    else if (p.startsWith(sp + '/')) p = p.slice(sp.length)
  }
  const base = new URL(baseUrl)
  const joined = (base.pathname.replace(/\/$/, '') + (p === '/' ? '' : p)) || '/'
  return new URL(joined + search, base.origin)
}

export class UpstreamPool {
  private agents = new Map<string, Agent>()
  constructor(private allowPrivate: boolean) {}

  private agent(u: SnapshotUpstream): Agent {
    const k = `${u.id}:${u.connectTimeoutMs}:${u.tlsVerify}`
    let a = this.agents.get(k)
    if (!a) {
      a = new Agent({ connections: 100, keepAliveTimeout: 90_000, connect: { timeout: u.connectTimeoutMs, rejectUnauthorized: u.tlsVerify, lookup: guardedLookup(this.allowPrivate) as any } })
      this.agents.set(k, a)
    }
    return a
  }

  async request(u: SnapshotUpstream, url: URL, init: { method: string; headers: Headers; body: ReadableStream | null; timeoutMs: number }) {
    // Redirects are returned to the client as-is, never followed (they could point somewhere internal).
    return undiciFetch(url, {
      method: init.method,
      headers: init.headers as any,
      body: init.body as any,
      duplex: 'half',
      redirect: 'manual',
      dispatcher: this.agent(u),
      signal: AbortSignal.timeout(init.timeoutMs),
    } as any)
  }

  async close() {
    await Promise.all([...this.agents.values()].map((a) => a.close()))
    this.agents.clear()
  }
}
