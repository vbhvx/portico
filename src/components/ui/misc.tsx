import { cn } from '@/lib/utils'

export function Surface({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) {
  return <div {...p} className={cn('rounded-lg border border-line bg-surface', className)} />
}

export function PageHeader({ title, children, sub }: { title: string; sub?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">{title}</h1>
        {sub && <p className="mt-1 max-w-2xl text-sm text-ink-2">{sub}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  )
}

export function EmptyState({ title, children, action }: { title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-line-strong px-6 py-10 text-center">
      <p className="font-medium text-ink">{title}</p>
      {children && <p className="mx-auto mt-1 max-w-md text-sm text-ink-2">{children}</p>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  )
}

const tones = {
  ok: 'bg-ok-soft text-ok', deny: 'bg-deny-soft text-deny', warn: 'bg-warn-soft text-warn', signal: 'bg-signal-soft text-ink', neutral: 'bg-surface-2 text-ink-2',
}
const glyph = { ok: 'M3 8.5l3.2 3L13 4.5', deny: 'M4 4l8 8M12 4l-8 8', warn: 'M8 3v6M8 12v.5', signal: 'M8 3l3 5-3 5-3-5z', neutral: 'M4 8h8' }

/** Status is never colour alone: every pill carries a glyph and a word. */
export function StatusPill({ tone = 'neutral', children, className }: { tone?: keyof typeof tones; children: React.ReactNode; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium', tones[tone], className)}>
      <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={glyph[tone]} /></svg>
      {children}
    </span>
  )
}

export function ReasonBadge({ decision, reason }: { decision: string; reason: string | null }) {
  if (decision === 'allowed') return <StatusPill tone="ok">allowed</StatusPill>
  return <StatusPill tone={decision === 'blocked' ? 'deny' : 'warn'}>{reason ?? decision}</StatusPill>
}

export function StatusCode({ status }: { status: number }) {
  const tone = status >= 500 ? 'text-warn' : status >= 400 ? 'text-deny' : status >= 300 ? 'text-ink-2' : 'text-ok'
  return <span className={cn('mono text-sm font-medium', tone)}>{status}</span>
}

export function Meter({ value, max, label, warnAt = 0.8 }: { value: number; max: number; label: string; warnAt?: number }) {
  const pct = max > 0 ? Math.min(1, value / max) : 0
  const tone = pct >= 1 ? 'bg-deny' : pct >= warnAt ? 'bg-signal' : 'bg-ok'
  return (
    <div className="h-2 overflow-hidden rounded-full bg-surface-2" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.min(value, max)}>
      <div className={cn('h-full rounded-full', tone)} style={{ width: `${Math.max(pct * 100, value > 0 ? 2 : 0)}%` }} />
    </div>
  )
}

export function Stat({ label, value, sub, tone }: { label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: 'deny' | 'warn' }) {
  return (
    <Surface className="p-4">
      <p className="text-sm text-ink-2">{label}</p>
      <p className={cn('mt-1 text-2xl font-semibold tabular-nums tracking-tight', tone === 'deny' && 'text-deny', tone === 'warn' && 'text-warn')}>{value}</p>
      {sub && <p className="mt-0.5 text-xs text-muted">{sub}</p>}
    </Surface>
  )
}

export function Mono({ children, className }: { children: React.ReactNode; className?: string }) {
  return <code className={cn('mono rounded bg-surface-2 px-1.5 py-0.5 text-[0.8125rem] text-ink', className)}>{children}</code>
}

export function Dl({ items }: { items: [string, React.ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 text-sm">
      {items.map(([k, v]) => (<div key={k} className="contents"><dt className="text-ink-2">{k}</dt><dd className="min-w-0 break-words text-ink">{v}</dd></div>))}
    </dl>
  )
}
