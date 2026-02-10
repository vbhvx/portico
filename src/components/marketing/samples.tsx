import { cn } from '@/lib/utils'
import { ReasonBadge, StatusCode } from '@/components/ui/misc'

/** Static sample records, always labelled as samples. They use the same ReasonBadge and StatusCode as the real log. */
export const SAMPLE_LOG = [
  { t: '14:02:07', client: 'mobile-app', req: 'GET /v1/orders/9281', status: 200, decision: 'allowed', reason: null, ms: 38 },
  { t: '14:02:07', client: 'partner-api', req: 'POST /v1/orders', status: 201, decision: 'allowed', reason: null, ms: 91 },
  { t: '14:02:08', client: 'mobile-app', req: 'POST /v1/orders', status: 403, decision: 'blocked', reason: 'scope_missing', ms: 2, detail: 'needs orders:write, client has orders:read' },
  { t: '14:02:08', client: 'batch-sync', req: 'GET /v1/orders?page=412', status: 429, decision: 'blocked', reason: 'rate_limited', ms: 1, detail: 'client limit 60 per minute, retry after 11 s' },
  { t: '14:02:09', client: '(no key)', req: 'GET /v1/orders/9282', status: 401, decision: 'blocked', reason: 'credential_missing', ms: 1 },
  { t: '14:02:09', client: 'partner-api', req: 'GET /v1/orders/9283', status: 200, decision: 'allowed', reason: null, ms: 44 },
] as const

export function SampleLog({ rows = SAMPLE_LOG, animate = true, className }: { rows?: readonly (typeof SAMPLE_LOG)[number][]; animate?: boolean; className?: string }) {
  return (
    <div className={cn('night overflow-hidden rounded-xl border border-night-line bg-night text-night-ink shadow-[var(--shadow)]', className)}>
      <div className="flex items-center justify-between border-b border-night-line px-4 py-2.5 text-xs text-night-muted">
        <span className="flex items-center gap-2"><span className="inline-block h-2 w-2 rounded-full bg-ok pulse" aria-hidden="true" /> Live log, production</span>
        <span>Sample data</span>
      </div>
      <ul className="divide-y divide-night-line text-sm">
        {rows.map((r, i) => (
          <li key={i} className={cn(animate && 'slide-in')} style={{ ['--d' as string]: `${600 + i * 420}ms` }}>
            <div className="grid grid-cols-[3.8rem_1fr_auto] items-center gap-x-3 gap-y-1 px-4 py-2.5 sm:grid-cols-[4.5rem_9rem_1fr_3rem_auto]">
              <span className="mono text-xs text-night-muted">{r.t}</span>
              <span className="truncate text-night-ink">{r.client}</span>
              <span className="mono col-span-3 truncate text-xs text-night-muted sm:col-span-1">{r.req}</span>
              <span className="[&_span]:!text-inherit"><StatusCode status={r.status} /></span>
              <span className="justify-self-end"><ReasonBadge decision={r.decision} reason={r.reason} /></span>
            </div>
            {'detail' in r && r.detail && <p className="px-4 pb-2.5 pl-[4.8rem] text-xs text-night-muted max-sm:pl-4">{r.detail}</p>}
          </li>
        ))}
      </ul>
    </div>
  )
}
