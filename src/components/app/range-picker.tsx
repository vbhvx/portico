import Link from 'next/link'
import { cn } from '@/lib/utils'
import { RANGES, type RangeKey } from '@/modules/analytics'

export function RangePicker({ base, current, extra = '' }: { base: string; current: RangeKey; extra?: string }) {
  return (
    <div role="group" aria-label="Time range" className="inline-flex rounded-md border border-line bg-surface p-0.5 text-sm">
      {(Object.keys(RANGES) as RangeKey[]).map((r) => (
        <Link key={r} href={`${base}?range=${r}${extra}`} aria-current={current === r ? 'true' : undefined} className={cn('rounded px-2.5 py-1', current === r ? 'bg-ink text-bg' : 'text-ink-2 hover:text-ink')}>{r}</Link>
      ))}
    </div>
  )
}

export const parseRange = (v: string | undefined): RangeKey => (v && v in RANGES ? (v as RangeKey) : '1h')
