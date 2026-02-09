'use client'
import { useEffect, useState } from 'react'
import { StatusPill } from '@/components/ui/misc'

interface P { version: number; state: 'none' | 'pending' | 'applied'; applied: number; total: number }

/** Config version plus the propagation indicator. Polls every 2.5 s; green when every live gateway has this version. */
export function ConfigBadge({ ws, env, initial }: { ws: string; env: string; initial: P }) {
  const [p, setP] = useState<P>(initial)
  useEffect(() => {
    let stop = false
    const tick = async () => {
      try { const r = await fetch(`/api/console/propagation?ws=${ws}&env=${env}`, { cache: 'no-store' }); if (r.ok && !stop) setP(await r.json()) } catch {}
    }
    const t = setInterval(tick, 2500)
    return () => { stop = true; clearInterval(t) }
  }, [ws, env])
  return (
    <span className="inline-flex items-center gap-2 text-sm" aria-live="polite">
      <span className="mono rounded bg-surface-2 px-2 py-0.5 text-xs">config v{p.version}</span>
      {p.state === 'applied' && <StatusPill tone="ok">Applied on {p.applied}/{p.total} gateway{p.total === 1 ? '' : 's'}</StatusPill>}
      {p.state === 'pending' && <StatusPill tone="warn">Propagating, {p.applied}/{p.total} applied</StatusPill>}
      {p.state === 'none' && <StatusPill tone="neutral">No gateway connected</StatusPill>}
    </span>
  )
}
