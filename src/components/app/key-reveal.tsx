'use client'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { Dialog } from '@/components/ui/dialog'
import { ActionForm } from '@/components/ui/form'
import type { ActionState } from '@/lib/server/action-types'

/**
 * An ActionForm whose successful result carries a key. The plaintext lives only in this component's state, in a modal
 * the person must dismiss deliberately; it is also kept in sessionStorage so the in-console tester can prefill it, and is cleared with the tab.
 */
export function KeyRevealForm({ action, children, className, title = 'Your new key' }: { action: (p: ActionState, fd: FormData) => Promise<ActionState>; children: React.ReactNode; className?: string; title?: string }) {
  const [key, setKey] = useState<{ plaintext: string; last4: string; note?: string } | null>(null)
  return (
    <>
      <ActionForm
        action={action}
        className={className}
        resetOnSuccess
        onSuccess={(s) => {
          const k = s.data?.key
          if (typeof k === 'string') {
            setKey({ plaintext: k, last4: String(s.data?.last4 ?? ''), note: typeof s.data?.note === 'string' ? s.data.note : undefined })
            try { sessionStorage.setItem('portico:lastKey', k) } catch {}
          }
        }}
      >
        {children}
      </ActionForm>
      <Dialog open={!!key} onClose={() => setKey(null)} title={title} dismissible={false}>
        {key && (
          <div className="space-y-4">
            <p className="text-sm text-ink-2">Copy this key now. Portico stores only a hash of it, so it cannot be shown again. Anyone with this key can call your routes as this client.</p>
            {key.note && <p className="text-sm text-ink">{key.note}</p>}
            <p className="mono break-all rounded-md border border-line-strong bg-bg p-3 text-sm" data-testid="plaintext-key">{key.plaintext}</p>
            <div className="flex items-center justify-between gap-3">
              <CopyButton value={key.plaintext} label="Copy key" />
              <Button type="button" onClick={() => setKey(null)}>I have copied it</Button>
            </div>
          </div>
        )}
      </Dialog>
    </>
  )
}
