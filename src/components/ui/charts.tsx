import type { SeriesPoint } from '@/modules/analytics'

/**
 * Stacked bars of requests per interval (allowed, blocked, errors) with a p95 caption, drawn as inline SVG.
 * The same data is available as a table underneath, so the chart is never the only way to read it.
 */
export function RequestChart({ points, tz = 'UTC', height = 140 }: { points: SeriesPoint[]; tz?: string; height?: number }) {
  const max = Math.max(1, ...points.map((p) => p.total))
  const w = 600
  const bw = w / Math.max(points.length, 1)
  const label = (t: Date) => new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: tz }).format(new Date(t))
  const total = points.reduce((a, p) => a + p.total, 0)
  const summary = `Requests per interval, ${points.length} intervals, ${total} in total.`
  return (
    <div>
      <svg viewBox={`0 0 ${w} ${height}`} className="w-full" role="img" aria-label={summary} preserveAspectRatio="none" style={{ height }}>
        {[0.25, 0.5, 0.75].map((g) => <line key={g} x1="0" x2={w} y1={height * g} y2={height * g} stroke="var(--line)" strokeWidth="1" vectorEffect="non-scaling-stroke" />)}
        {points.map((p, i) => {
          const ok = Math.max(0, p.total - p.blocked - p.errors)
          const hOk = (ok / max) * (height - 4)
          const hBl = (p.blocked / max) * (height - 4)
          const hEr = (p.errors / max) * (height - 4)
          const x = i * bw + bw * 0.12
          const bwi = bw * 0.76
          return (
            <g key={i}>
              <rect x={x} y={height - hOk} width={bwi} height={hOk} fill="var(--ok)" opacity="0.85" rx="1.5" />
              <rect x={x} y={height - hOk - hBl} width={bwi} height={hBl} fill="var(--deny)" rx="1.5" />
              <rect x={x} y={height - hOk - hBl - hEr} width={bwi} height={hEr} fill="var(--warn)" rx="1.5" />
            </g>
          )
        })}
      </svg>
      <div className="mt-1 flex justify-between text-xs text-muted"><span>{points[0] ? label(points[0].t) : ''}</span><span>{points.length ? label(points[points.length - 1]!.t) : ''}</span></div>
      <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-2">
        <span><i className="mr-1 inline-block h-2 w-2 rounded-sm bg-ok align-baseline" aria-hidden="true" />Allowed</span>
        <span><i className="mr-1 inline-block h-2 w-2 rounded-sm bg-deny align-baseline" aria-hidden="true" />Blocked</span>
        <span><i className="mr-1 inline-block h-2 w-2 rounded-sm bg-warn align-baseline" aria-hidden="true" />Upstream or gateway errors</span>
      </p>
      <details className="mt-2 text-sm">
        <summary className="cursor-pointer text-ink-2">View as a table</summary>
        <div className="mt-2 max-h-56 overflow-auto rounded-md border border-line">
          <table className="w-full text-left text-xs">
            <thead className="bg-surface-2/60 text-ink-2"><tr><th className="px-3 py-1.5 font-medium">Interval end</th><th className="px-3 py-1.5 font-medium">Requests</th><th className="px-3 py-1.5 font-medium">Blocked</th><th className="px-3 py-1.5 font-medium">Errors</th><th className="px-3 py-1.5 font-medium">p95 ms</th></tr></thead>
            <tbody>{points.map((p, i) => <tr key={i} className="border-t border-line"><td className="px-3 py-1">{label(p.t)}</td><td className="px-3 py-1 tabular-nums">{p.total}</td><td className="px-3 py-1 tabular-nums">{p.blocked}</td><td className="px-3 py-1 tabular-nums">{p.errors}</td><td className="px-3 py-1 tabular-nums">{Math.round(p.p95)}</td></tr>)}</tbody>
          </table>
        </div>
      </details>
    </div>
  )
}
