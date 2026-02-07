'use client'
import { useState } from 'react'
import { ActionForm, Input, SubmitButton } from '@/components/ui/form'
import { Button } from '@/components/ui/button'
import type { ActionState } from '@/lib/server/action-types'

const METHODS = [
  { id: 'totp', label: 'Authenticator app', hint: 'The 6-digit code from your app.' },
  { id: 'email', label: 'Emailed code', hint: 'A 6-digit code sent to your email.' },
  { id: 'recovery', label: 'Recovery code', hint: 'One of the codes you saved when you turned on two-factor.' },
] as const

export function OtpForm({ verify, send, next, totp, email }: { verify: (p: ActionState, fd: FormData) => Promise<ActionState>; send: () => Promise<ActionState>; next?: string; totp: boolean; email: boolean }) {
  const methods = METHODS.filter((m) => (m.id === 'totp' ? totp : m.id === 'email' ? email : true))
  const [method, setMethod] = useState<(typeof METHODS)[number]['id']>(methods[0]!.id)
  const [sent, setSent] = useState<string | null>(null)
  const m = METHODS.find((x) => x.id === method)!
  return (
    <ActionForm action={verify} className="mt-6">
      {next && <input type="hidden" name="next" value={next} />}
      <input type="hidden" name="method" value={method} />
      <div role="tablist" aria-label="Verification method" className="flex flex-wrap gap-2">
        {methods.map((x) => <button key={x.id} type="button" role="tab" aria-selected={method === x.id} onClick={() => setMethod(x.id)} className={`rounded-md border px-3 py-1.5 text-sm ${method === x.id ? 'border-ink bg-ink text-bg' : 'border-line-strong hover:bg-surface-2'}`}>{x.label}</button>)}
      </div>
      <Input label="Code" name="code" inputMode={method === 'recovery' ? 'text' : 'numeric'} autoComplete="one-time-code" required autoFocus hint={m.hint} />
      {method === 'email' && (
        <div>
          <Button type="button" variant="secondary" size="sm" onClick={async () => { const r = await send(); setSent(r?.message ?? r?.error ?? null) }}>Send me a code</Button>
          {sent && <p role="status" className="mt-2 text-xs text-ink-2">{sent}</p>}
        </div>
      )}
      <SubmitButton className="w-full" pendingLabel="Checking...">Verify and continue</SubmitButton>
    </ActionForm>
  )
}
