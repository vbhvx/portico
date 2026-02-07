import { redirect } from 'next/navigation'
import { ActionForm, Input, SubmitButton } from '@/components/ui/form'
import { run, raw } from '@/lib/server/actions'
import { getRequestMeta } from '@/lib/server/session'
import { resetPassword } from '@/modules/identity'

export const metadata = { title: 'Choose a new password' }

async function reset(_p: unknown, fd: FormData) {
  'use server'
  return run(async () => {
    if (raw(fd, 'password') !== raw(fd, 'confirm')) return { ok: false, error: 'The two passwords do not match.', field: 'confirm' }
    await resetPassword(raw(fd, 'token'), raw(fd, 'password'), await getRequestMeta())
    redirect('/login?reset=1')
  })
}

export default async function ResetPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams
  return (
    <>
      <h1 className="text-3xl font-semibold tracking-tight">Choose a new password</h1>
      <p className="mt-2 text-sm text-ink-2">This signs you out everywhere, then you log in again with the new password.</p>
      {!token ? <p role="alert" className="mt-6 text-deny">This page needs the link from your email.</p> : (
        <ActionForm action={reset} className="mt-6">
          <input type="hidden" name="token" value={token} />
          <Input label="New password" name="password" type="password" autoComplete="new-password" required minLength={8} hint="At least 8 characters." />
          <Input label="Repeat it" name="confirm" type="password" autoComplete="new-password" required />
          <SubmitButton className="w-full" pendingLabel="Saving...">Change password</SubmitButton>
        </ActionForm>
      )}
    </>
  )
}
