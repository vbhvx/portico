'use client'
import { useMemo, useRef, useState } from 'react'
import { Router } from '@/core/router'
import { normalizePath } from '@/core/pattern'
import { scopeGranted } from '@/core/scopes'
import type { Rule } from '@/core/limits'
import { MemoryCounterStore } from '@/gateway/counters'
import { GATEWAY_ERRORS, type GatewayErrorCode } from '@/core/contract'
import { Button } from '@/components/ui/button'
import { ReasonBadge, StatusCode } from '@/components/ui/misc'

/**
 * Runs the real route matcher, scope check and token-bucket code from the gateway, in the browser, against a fixed sample setup.
 * Nothing leaves the page. Counters are local to this demo.
 */
const ROUTES = [
  { id: 'rt_read', pathPattern: '/v1/orders/*', methods: ['GET'], host: null, scopes: ['orders:read'], auth: true },
  { id: 'rt_write', pathPattern: '/v1/orders', methods: ['POST'], host: null, scopes: ['orders:write'], auth: true },
  { id: 'rt_health', pathPattern: '/v1/health', methods: ['GET'], host: null, scopes: [], auth: false },
]
const CLIENTS: Record<string, { name: string; scopes: string[]; status: 'active' | 'suspended' | 'revoked'; rule: Rule | null; note: string }> = {
  none: { name: 'No key', scopes: [], status: 'active', rule: null, note: 'Sends no credential.' },
  mobile: { name: 'mobile-app', scopes: ['orders:read'], status: 'active', rule: { key: 'client:mobile', source: 'client', limit: 5, windowSeconds: 10 }, note: 'Scope orders:read. Limit 5 requests per 10 seconds.' },
  partner: { name: 'partner-api', scopes: ['orders:read', 'orders:write'], status: 'active', rule: { key: 'client:partner', source: 'client', limit: 100, windowSeconds: 10 }, note: 'Scopes orders:read and orders:write. Limit 100 per 10 seconds.' },
  legacy: { name: 'legacy-importer', scopes: ['orders:read'], status: 'suspended', rule: null, note: 'Suspended by an admin.' },
}
const PRESETS = [
  { label: 'Read an order', method: 'GET', path: '/v1/orders/42' },
  { label: 'Create an order', method: 'POST', path: '/v1/orders' },
  { label: 'Health check', method: 'GET', path: '/v1/health' },
  { label: 'Unknown path', method: 'GET', path: '/v2/anything' },
]

interface Result { n: number; client: string; method: string; path: string; status: number; decision: 'allowed' | 'blocked'; reason: string | null; headers: string[]; why: string }

export function RequestDemo() {
  const [client, setClient] = useState('mobile')
  const [preset, setPreset] = useState(0)
  const [results, setResults] = useState<Result[]>([])
  const counters = useRef(new MemoryCounterStore())
  const seq = useRef(0)
  const router = useMemo(() => new Router(ROUTES), [])

  async function send() {
    const c = CLIENTS[client]!
    const p = PRESETS[preset]!
    const n = ++seq.current
    const base = { n, client: c.name, method: p.method, path: p.path }
    const refuse = (code: GatewayErrorCode, why: string, headers: string[] = []): Result => ({ ...base, status: GATEWAY_ERRORS[code].status, decision: 'blocked', reason: code, headers, why })
    const path = normalizePath(p.path)
    const hit = path ? router.match(null, p.method, path) : null
    if (!hit) return add(refuse('route_not_found', 'No route matches this method and path.'))
    const route = ROUTES.find((r) => r.id === hit.route.id)!
    if (route.auth) {
      if (client === 'none') return add(refuse('credential_missing', 'This route needs a key and none was sent.'))
      if (c.status !== 'active') return add(refuse('client_suspended', 'The key is valid but its client is suspended.'))
      const missing = route.scopes.filter((s) => !scopeGranted(s, c.scopes))
      if (missing.length) return add(refuse('scope_missing', `Route needs ${route.scopes.join(', ')}; the client has ${c.scopes.join(', ') || 'no scopes'}.`))
      if (c.rule) {
        const d = await counters.current.take([c.rule], [], Date.now())
        if (!d.ok) return add(refuse('rate_limited', `The ${d.rule} client limit is used up.`, [`Retry-After: ${d.retryAfterSeconds}`, 'X-RateLimit-Remaining: 0']))
        return add({ ...base, status: 200, decision: 'allowed', reason: null, headers: [`X-RateLimit-Remaining: ${d.remaining}`], why: `Matched ${route.pathPattern}, scope ok, ${d.remaining} requests left in this window.` })
      }
    }
    add({ ...base, status: 200, decision: 'allowed', reason: null, headers: [], why: `Matched ${route.pathPattern}.` })
  }
  function add(r: Result) { setResults((x) => [r, ...x].slice(0, 12)) }
  async function burst() { for (let i = 0; i < 8; i++) await send() }

  return (
    <div className="grid gap-6 lg:grid-cols-[22rem_1fr]">
      <div className="space-y-5 rounded-xl border border-line bg-surface p-5">
        <fieldset>
          <legend className="text-sm font-medium">Who is calling</legend>
          <div className="mt-2 space-y-1.5">
            {Object.entries(CLIENTS).map(([id, c]) => (
              <label key={id} className="flex cursor-pointer items-start gap-3 rounded-md border border-line p-2.5 has-[:checked]:border-signal has-[:checked]:bg-signal-soft/40">
                <input type="radio" name="client" value={id} checked={client === id} onChange={() => setClient(id)} className="mt-1 accent-[var(--signal)]" />
                <span><span className="block text-sm font-medium">{c.name}</span><span className="block text-xs text-ink-2">{c.note}</span></span>
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="text-sm font-medium">What they ask for</legend>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {PRESETS.map((p, i) => (
              <button key={p.label} type="button" onClick={() => setPreset(i)} aria-pressed={preset === i} className={`rounded-md border px-3 py-2 text-left text-sm ${preset === i ? 'border-signal bg-signal-soft/40' : 'border-line hover:bg-surface-2'}`}>
                <span className="block font-medium">{p.label}</span><span className="mono block text-xs text-ink-2">{p.method} {p.path}</span>
              </button>
            ))}
          </div>
        </fieldset>
        <div className="flex gap-2"><Button onClick={send}>Send request</Button><Button variant="secondary" onClick={burst}>Send 8 at once</Button></div>
        <p className="text-xs text-muted">This demo runs Portico&apos;s own route matcher, scope check and token bucket in your browser. No request leaves the page.</p>
      </div>
      <div className="min-h-64 rounded-xl border border-line bg-surface" aria-live="polite" aria-label="Results">
        {results.length === 0 ? <p className="p-6 text-sm text-ink-2">Pick a caller and a request, then send it. The decision and the reason appear here.</p> : (
          <ul className="divide-y divide-line">
            {results.map((r) => (
              <li key={r.n} className="slide-in px-4 py-3">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <StatusCode status={r.status} />
                  <span className="mono text-sm">{r.method} {r.path}</span>
                  <span className="text-sm text-ink-2">from {r.client}</span>
                  <span className="ml-auto"><ReasonBadge decision={r.decision} reason={r.reason} /></span>
                </div>
                <p className="mt-1 text-sm text-ink-2">{r.why}</p>
                {r.headers.length > 0 && <p className="mono mt-1 text-xs text-muted">{r.headers.join('  ')}</p>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
