'use client'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { ActionForm, Input, SubmitButton } from '@/components/ui/form'
import type { ActionState } from '@/lib/server/action-types'

export function DeleteForm({ action, send }: { action: (p: ActionState, fd: FormData) => Promise<ActionState>; send: () => Promise<ActionState> }) {
  const [msg, setMsg] = useState<string | null>(null)
  return (
    <ActionForm action={action}>
      <Input label="Your password" name="password" type="password" autoComplete="current-password" required />
      <div>
        <Input label="Emailed code" name="code" inputMode="numeric" autoComplete="one-time-code" required />
        <Button type="button" variant="secondary" size="sm" className="mt-2" onClick={async () => { const r = await send(); setMsg(r?.message ?? r?.error ?? null) }}>Email me a code</Button>
        {msg && <p role="status" className="mt-1 text-xs text-ink-2">{msg}</p>}
      </div>
      <SubmitButton variant="danger" pendingLabel="Deleting...">Delete my account permanently</SubmitButton>
    </ActionForm>
  )
}
