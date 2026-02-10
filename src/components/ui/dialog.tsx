'use client'
import { useEffect, useRef } from 'react'
import { cn } from '@/lib/utils'

/** Native <dialog>: focus is trapped and restored by the browser, Escape closes it. */
export function Dialog({ open, onClose, title, children, className, dismissible = true }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode; className?: string; dismissible?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => { if (!dismissible) e.preventDefault(); else onClose() }}
      onClose={() => { if (open) onClose() }}
      className={cn('m-auto w-[min(92vw,34rem)] rounded-xl border border-line bg-surface p-0 shadow-[var(--shadow)]', className)}
    >
      {open && <div className="p-6"><h2 className="text-lg font-semibold tracking-tight">{title}</h2><div className="mt-4">{children}</div></div>}
    </dialog>
  )
}
