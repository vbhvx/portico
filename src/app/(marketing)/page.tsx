import Link from 'next/link'
import { SampleLog } from '@/components/marketing/samples'
import { EndCta } from '@/components/marketing/chrome'
import { LinkButton, buttonClass } from '@/components/ui/button'
import { Meter, ReasonBadge, StatusPill } from '@/components/ui/misc'
import { PLANS } from '@/lib/plans'
import { money } from '@/lib/utils'

export const metadata = { title: { absolute: 'Portico: one front door for your APIs' } }

const PIPELINE = [
  { name: 'Match the route', body: 'Host, method and path pick one route. The most specific pattern wins.', fail: 'route_not_found, 404' },
  { name: 'Check the credential', body: 'API key or 15-minute access token, checked against the config the gateway holds in memory.', fail: 'credential_invalid, credential_revoked, credential_expired, 401' },
  { name: 'Check the scope', body: 'The client must hold every scope the route requires.', fail: 'scope_missing, client_suspended, 403' },
  { name: 'Apply the limits', body: 'Plan, client and route limits and quotas. The lowest one decides.', fail: 'rate_limited, quota_exceeded, 429 with Retry-After' },
  { name: 'Send it upstream', body: 'Timeouts, a circuit breaker per upstream, and no leaking of upstream error bodies.', fail: 'upstream_error, upstream_timeout, 502 to 504' },
]

export default function Landing() {
  const plans = PLANS
  return (
    <>
      {/* 1. Opening */}
      <section aria-labelledby="hero" className="mx-auto grid max-w-6xl items-center gap-10 px-4 pb-16 pt-12 sm:px-6 lg:grid-cols-[1.05fr_1fr] lg:pt-20">
        <div>
          <h1 id="hero" className="rise text-balance text-4xl font-semibold tracking-tight sm:text-5xl lg:text-[3.4rem] lg:leading-[1.05]">Every API request meets a gate before it reaches your service.</h1>
          <p className="rise mt-5 max-w-xl text-lg text-ink-2" style={{ ['--d' as string]: '120ms' }}>Portico checks the key, the scope and the limit, sends the request to the right upstream, and records why it was allowed or refused.</p>
          <div className="rise mt-8 flex flex-wrap gap-3" style={{ ['--d' as string]: '240ms' }}>
            <LinkButton href="/signup" size="lg">Sign up</LinkButton>
            <LinkButton href="/login" variant="secondary" size="lg">Log in</LinkButton>
          </div>
          <p className="rise mt-4 text-sm text-muted" style={{ ['--d' as string]: '320ms' }}>Free plan: 3 routes, 5 clients, 100,000 requests a month, 7-day logs.</p>
        </div>
        <div className="rise" style={{ ['--d' as string]: '200ms' }}><SampleLog /></div>
      </section>

      {/* 2. The path of one request */}
      <section aria-labelledby="path" className="border-y border-line bg-surface">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
          <h2 id="path" className="max-w-2xl text-3xl font-semibold tracking-tight">Five checks, in this order, before any upstream work.</h2>
          <p className="mt-3 max-w-2xl text-ink-2">Everything except the last step is decided from memory, so a refused request never costs your service a connection.</p>
          <ol className="mt-10 grid gap-0 md:grid-cols-5">
            {PIPELINE.map((s, i) => (
              <li key={s.name} className="relative border-l border-line-strong pb-8 pl-5 md:border-l-0 md:border-t md:pb-0 md:pl-0 md:pr-5 md:pt-5">
                <span className="absolute -left-[5px] top-1 h-2.5 w-2.5 rounded-full bg-signal md:-top-[5px] md:left-0" aria-hidden="true" />
                <h3 className="font-medium">{i + 1}. {s.name}</h3>
                <p className="mt-1 text-sm text-ink-2">{s.body}</p>
                <p className="mono mt-2 text-xs text-muted">{s.fail}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* 3. Refusals explain themselves */}
      <section aria-labelledby="why" className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-20 sm:px-6 lg:grid-cols-2">
        <div>
          <h2 id="why" className="text-3xl font-semibold tracking-tight">When a call is refused, both sides can see why.</h2>
          <p className="mt-3 text-ink-2">The caller gets a stable code and a request id. You get the log record with the rule that fired: which scope was missing, which limit was hit, whether the key was rotated out.</p>
          <p className="mt-3 text-ink-2">Filter the log by client, route, status or decision, share the filtered URL, and fix the cause from the same screen.</p>
          <Link href="/docs/errors" className={buttonClass('secondary', 'md', 'mt-6')}>Read the error contract</Link>
        </div>
        <div className="space-y-3">
          <figure className="night rounded-xl border border-night-line bg-night p-4 text-night-ink">
            <figcaption className="mb-2 text-xs text-night-muted">What the caller receives, sample</figcaption>
            <pre className="mono overflow-x-auto text-[0.8125rem] leading-6">{`HTTP/1.1 403 Forbidden
X-Request-Id: 6f1c2a90-3b1e-4c5d-9a77-0e41d8c2b5aa

{ "error": { "code": "scope_missing",
  "message": "The client does not have the scope this route requires.",
  "request_id": "6f1c2a90-3b1e-4c5d-9a77-0e41d8c2b5aa" } }`}</pre>
          </figure>
          <figure className="rounded-xl border border-line bg-surface p-4">
            <figcaption className="mb-2 flex items-center justify-between text-xs text-muted"><span>What you see in the log, sample</span><ReasonBadge decision="blocked" reason="scope_missing" /></figcaption>
            <dl className="grid grid-cols-[7rem_1fr] gap-y-1.5 text-sm">
              <dt className="text-ink-2">Client</dt><dd>mobile-app</dd>
              <dt className="text-ink-2">Route</dt><dd className="mono">POST /v1/orders</dd>
              <dt className="text-ink-2">Required</dt><dd className="mono">orders:write</dd>
              <dt className="text-ink-2">Client has</dt><dd className="mono">orders:read</dd>
              <dt className="text-ink-2">Fix</dt><dd>Add orders:write to the client.</dd>
            </dl>
          </figure>
        </div>
      </section>

      {/* 4. Keys */}
      <section aria-labelledby="keys" className="border-y border-line bg-surface">
        <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-20 sm:px-6 lg:grid-cols-[1fr_1.1fr]">
          <div className="order-2 lg:order-1">
            <div className="rounded-xl border border-line bg-bg p-5">
              <p className="text-sm font-medium">New key for mobile-app</p>
              <p className="mt-1 text-sm text-ink-2">Copy it now. Portico keeps only a hash, so it cannot show this key again.</p>
              <p className="mono mt-3 break-all rounded-md border border-line-strong bg-surface p-3 text-sm">pk_live_Qm4xT9aB_Ke8wLr2JdN7uVc5HfYp0sZgA3tXb6Mn</p>
              <div className="mt-4 divide-y divide-line text-sm">
                <div className="flex items-center justify-between py-2"><span>Rotate, keep the old key for 15 minutes</span><StatusPill tone="signal">overlap</StatusPill></div>
                <div className="flex items-center justify-between py-2"><span>Revoke, rejected within 5 seconds</span><StatusPill tone="deny">revoked</StatusPill></div>
              </div>
              <p className="mt-3 text-xs text-muted">Sample key, not valid.</p>
            </div>
          </div>
          <div className="order-1 lg:order-2">
            <h2 id="keys" className="text-3xl font-semibold tracking-tight">Keys you can hand out and take back.</h2>
            <p className="mt-3 text-ink-2">A key belongs to one client, and a client to one environment. Rotate a key with an overlap so callers have time to switch, or revoke it when it leaks. A client can also trade its key for a 15-minute access token.</p>
          </div>
        </div>
      </section>

      {/* 5. Limits */}
      <section aria-labelledby="limits" className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-20 sm:px-6 lg:grid-cols-[1fr_1.1fr]">
        <div>
          <h2 id="limits" className="text-3xl font-semibold tracking-tight">Tighten a noisy client without touching anyone else.</h2>
          <p className="mt-3 text-ink-2">Set limits per client, per route, or for one client on one route. Portico applies every limit that matches and the lowest one decides, with counters you can watch while it happens.</p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-5">
          <p className="text-sm font-medium">batch-sync on GET /v1/orders, sample</p>
          <ul className="mt-4 space-y-4 text-sm">
            {[['Plan (Team)', '6,000 / min', 0.1, false], ['Client limit', '600 / min', 0.55, false], ['Client on this route', '60 / min', 1, true]].map(([n, v, p, hot]) => (
              <li key={String(n)}>
                <div className="flex items-baseline justify-between"><span>{n}</span><span className="mono text-ink-2">{v}</span></div>
                <div className="mt-1.5"><Meter value={Number(p) * 100} max={100} label={String(n)} /></div>
                {hot && <p className="mt-1.5 text-xs text-deny">This one decides. 3 of the last 20 requests were answered 429 with Retry-After.</p>}
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* 6. Propagation */}
      <section aria-labelledby="propagation" className="border-y border-line bg-surface">
        <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-20 sm:px-6 lg:grid-cols-2">
          <div>
            <h2 id="propagation" className="text-3xl font-semibold tracking-tight">Changes go live in seconds, and you can see when.</h2>
            <p className="mt-3 text-ink-2">Gateways hold a signed snapshot of your config and swap it atomically when a new version appears. If the console is unreachable they keep serving the last good one. Each route shows whether every gateway has caught up.</p>
          </div>
          <div className="rounded-xl border border-line bg-bg p-5 text-sm">
            <div className="flex items-center justify-between"><span className="font-medium">orders-read</span><span className="mono text-xs text-ink-2">config v42</span></div>
            <div className="mt-3 space-y-2">
              <div className="flex items-center justify-between"><span className="text-ink-2">gw-1</span><StatusPill tone="ok">applied v42</StatusPill></div>
              <div className="flex items-center justify-between"><span className="text-ink-2">gw-2</span><StatusPill tone="ok">applied v42</StatusPill></div>
              <div className="flex items-center justify-between"><span className="text-ink-2">gw-3</span><StatusPill tone="warn">still on v41</StatusPill></div>
            </div>
            <p className="mt-3 text-xs text-muted">Sample. The real indicator reads gateway heartbeats.</p>
          </div>
        </div>
      </section>

      {/* 7. Governance */}
      <section aria-labelledby="gov" className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
        <h2 id="gov" className="max-w-2xl text-3xl font-semibold tracking-tight">Every change is written down, with who made it.</h2>
        <p className="mt-3 max-w-2xl text-ink-2">Owners, admins, developers and viewers each see and change only what their role allows. Developers work in staging. Dangerous actions ask for your password again.</p>
        <div className="mt-8 overflow-hidden rounded-xl border border-line bg-surface text-sm">
          {[
            ['Priya Rao', 'limit.created', 'batch-sync on GET /v1/orders: 60 per minute'],
            ['Marcus Lee', 'key.rotated', 'mobile-app, old key valid for 15 more minutes'],
            ['Lena Ortiz', 'route.created', 'orders-read in staging'],
            ['Priya Rao', 'client.suspended', 'legacy-importer'],
          ].map(([who, what, detail], i) => (
            <div key={i} className="grid grid-cols-[1fr] gap-1 border-b border-line px-4 py-3 last:border-0 sm:grid-cols-[9rem_10rem_1fr] sm:gap-4">
              <span className="font-medium">{who}</span><span className="mono text-ink-2">{what}</span><span className="text-ink-2">{detail}</span>
            </div>
          ))}
        </div>
        <p className="mt-2 text-xs text-muted">Sample audit entries.</p>
      </section>

      {/* 8. Getting started */}
      <section aria-labelledby="start" className="border-y border-line bg-surface">
        <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
          <h2 id="start" className="max-w-2xl text-3xl font-semibold tracking-tight">From sign-up to a logged request in one sitting.</h2>
          <ol className="mt-8 grid gap-x-10 gap-y-6 sm:grid-cols-2">
            {['Verify your email and name a workspace.', 'Register an upstream: a name and a base URL.', 'Create a route that maps a public path to it.', 'Create a client and issue its first key.', 'Send a test request from the console.', 'Open the request in the live log and read the decision.'].map((s, i) => (
              <li key={s} className="flex gap-3"><span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-night text-xs font-semibold text-night-ink" aria-hidden="true">{i + 1}</span><span className="text-ink-2">{s}</span></li>
            ))}
          </ol>
          <div className="mt-8 flex flex-wrap gap-3"><Link href="/docs/quick-start" className={buttonClass('secondary')}>Read the quick start</Link><Link href="/explore" className={buttonClass('ghost')}>Try the request demo</Link></div>
        </div>
      </section>

      {/* 9. Plans */}
      <section aria-labelledby="plans" className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
        <h2 id="plans" className="text-3xl font-semibold tracking-tight">Start free, grow when the traffic does.</h2>
        <div className="mt-8 overflow-hidden rounded-xl border border-line bg-surface">
          {plans.map((p) => (
            <div key={p.id} className="grid items-center gap-2 border-b border-line px-5 py-4 last:border-0 sm:grid-cols-[8rem_1fr_auto] sm:gap-6">
              <span className="font-medium">{p.name}</span>
              <span className="text-sm text-ink-2">{p.limits.max_routes} routes, {p.limits.max_clients.toLocaleString('en-US')} clients, {p.limits.monthly_requests.toLocaleString('en-US')} requests a month, {p.limits.log_retention_days}-day logs</span>
              <span className="tnum font-medium">{p.priceCents === 0 ? 'Free' : `${money(p.priceCents)} a month`}</span>
            </div>
          ))}
        </div>
        <p className="mt-3 text-sm text-muted">Billing is simulated: no card is charged. <Link href="/pricing" className="underline underline-offset-2">See pricing details</Link>.</p>
      </section>

      <EndCta />
    </>
  )
}
