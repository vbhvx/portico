'use client'
import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Dialog } from '@/components/ui/dialog'

interface Entry { label: string; href: string; kind: string }

/** Cmd+K: pages from the nav, plus the current environment's routes and clients, fetched when the palette opens. */
export function CommandPalette({ open, onClose, ws, env, pages }: { open: boolean; onClose: () => void; ws: string | null; env: string | null; pages: { label: string; href: string }[] }) {
  const router = useRouter()
  const [q, setQ] = useState('')
  const [extra, setExtra] = useState<Entry[]>([])
  const [sel, setSel] = useState(0)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) return
    setQ(''); setSel(0)
    setTimeout(() => input.current?.focus(), 30)
    if (ws && env) fetch(`/api/console/palette?ws=${encodeURIComponent(ws)}&env=${env}`).then((r) => (r.ok ? r.json() : [])).then(setExtra).catch(() => setExtra([]))
  }, [open, ws, env])

  const all = useMemo<Entry[]>(() => [...extra, ...pages.map((p) => ({ ...p, kind: 'Page' }))], [extra, pages])
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase()
    return (t ? all.filter((e) => e.label.toLowerCase().includes(t)) : all).slice(0, 12)
  }, [all, q])

  const go = (e: Entry | undefined) => { if (e) { onClose(); router.push(e.href) } }
  return (
    <Dialog open={open} onClose={onClose} title="Jump to a page, route or client" className="mt-[12vh]">
      <input
        ref={input} value={q} onChange={(e) => { setQ(e.target.value); setSel(0) }} placeholder="Type a route, client or page" aria-label="Search" role="combobox" aria-expanded="true" aria-controls="palette-list"
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(s + 1, shown.length - 1)) }
          if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)) }
          if (e.key === 'Enter') go(shown[sel])
        }}
        className="h-10 w-full rounded-md border border-line-strong bg-bg px-3 text-sm"
      />
      <ul id="palette-list" role="listbox" className="mt-3 max-h-80 overflow-y-auto">
        {shown.length === 0 && <li className="px-3 py-6 text-center text-sm text-ink-2">Nothing matches.</li>}
        {shown.map((e, i) => (
          <li key={e.href + e.label} role="option" aria-selected={i === sel}>
            <button type="button" onClick={() => go(e)} onMouseMove={() => setSel(i)} className={`flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-sm ${i === sel ? 'bg-surface-2' : ''}`}>
              <span className="truncate">{e.label}</span><span className="ml-3 shrink-0 text-xs text-muted">{e.kind}</span>
            </button>
          </li>
        ))}
      </ul>
    </Dialog>
  )
}
