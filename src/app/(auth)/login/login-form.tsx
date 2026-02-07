'use client'
import { ActionForm, Input, SubmitButton, useActionResult } from '@/components/ui/form'
import type { ActionState } from '@/lib/server/action-types'

function Reactivate() {
  const s = useActionResult()
  if (s?.code !== 'ACCOUNT_DEACTIVATED') return null
  return (
    <div className="rounded-md border border-line-strong bg-signal-soft/50 p-3 text-sm">
      <p className="mb-2">Your data is kept for 30 days after deactivation. Reactivating restores your workspaces and their keys.</p>
      <SubmitButton name="reactivate" value="1" variant="signal" pendingLabel="Reactivating...">Reactivate and log in</SubmitButton>
    </div>
  )
}

export function LoginForm({ action, next }: { action: (p: ActionState, fd: FormData) => Promise<ActionState>; next?: string }) {
  return (
    <ActionForm action={action} className="mt-6">
      {next && <input type="hidden" name="next" value={next} />}
      <Input label="Email" name="email" type="email" autoComplete="email" required />
      <Input label="Password" name="password" type="password" autoComplete="current-password" required />
      <Reactivate />
      <SubmitButton className="w-full" pendingLabel="Logging in...">Log in</SubmitButton>
    </ActionForm>
  )
}
