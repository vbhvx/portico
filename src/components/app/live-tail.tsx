'use client'
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { ReasonBadge, StatusCode } from '@/components/ui/misc'
import { Button } from '@/components/ui/button'

interface Row { id: string; ts: string; method: string; path: string; status: number; decision: string; reason: string | null; client: string | null; route: string | null; ms: number }

/** Live tail over server-sent events. Read-only, sampled above 50 records a second, reconnects on its own with Last-Event-ID. */
export function LiveTail({ ws, env, filters }: { ws: string; env: string; filters: string }) {
  const [on, setOn] = useState(false)
  const [rows, setRows] = useState<Row[]>([])
  const [skipped, setSkipped] = useState(0)
  const [state, setState] = useState<'idle' | 'live' | 'reconnecting'>('idle')
  const es = useRef<EventSource | null>(null)
  useEffect(() => {
    if (!on) { es.current?.close(); setState('idle'); return }
    const src = new EventSource(`/api/console/logs-stream?ws=${ws}&env=${env}${filters}`)
    es.current = src
    src.onopen = () => setState('live')
    src.onerror = () => setState('reconnecting')
    src.onmessage = (e) => { try { const r = JSON.parse(e.data) as Row; setRows((x) => [r, ...x].slice(0, 100)) } catch {} }
    src.addEventListener('sampling', (e) => { try { setSkipped((s) => s + JSON.parse((e as MessageEvent).data).skipped) } catch {} })
    return () => src.close()
  }, [on, ws, env, filters])
  const base = `/app/w/${ws}/e/${env}`
  return (
    <section aria-label="Live tail" className="mb-6 rounded-lg border border-line bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
        <p className="text-sm font-medium">Live tail {state === 'live' && <span className="ml-2 text-xs font-normal text-ok">connected</span>}{state === 'reconnecting' && <span className="ml-2 text-xs font-normal text-warn">reconnecting</span>}</p>
        <Button type="button" variant={on ? 'secondary' : 'primary'} size="sm" onClick={() => { setOn(!on); if (!on) { setRows([]); setSkipped(0) } }}>{on ? 'Stop' : 'Start live tail'}</Button>
      </div>
      {on && (
        <div className="max-h-72 overflow-y-auto border-t border-line" aria-live="polite" aria-relevant="additions">
          {skipped > 0 && <p className="bg-warn-soft px-4 py-1.5 text-xs text-warn">Sampling: {skipped} records skipped to keep up.</p>}
          {rows.length === 0 ? <p className="px-4 py-6 text-sm text-ink-2">Waiting for requests. Send one from Test request.</p> : (
            <ul className="divide-y divide-line text-sm">{rows.map((r) => (
              <li key={r.id} className="slide-in flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2">
                <StatusCode status={r.status} /><Link href={`${base}/logs/${r.id}`} className="mono hover:underline">{r.method} {r.path}</Link>
                <span className="text-ink-2">{r.client ?? 'no client'}</span><span className="ml-auto flex items-center gap-2"><ReasonBadge decision={r.decision} reason={r.reason} /><span className="text-xs text-muted">{r.ms} ms</span></span>
              </li>))}</ul>
          )}
        </div>
      )}
    </section>
  )
}
