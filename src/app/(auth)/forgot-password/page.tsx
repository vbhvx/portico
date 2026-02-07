import Link from 'next/link'
import { ActionForm, Input, SubmitButton } from '@/components/ui/form'
import { run, str } from '@/lib/server/actions'
import { getRequestMeta } from '@/lib/server/session'
import { requestPasswordReset } from '@/modules/identity'

export const metadata = { title: 'Reset your password' }

async function forgot(_p: unknown, fd: FormData) {
  'use server'
  return run(async () => {
    await requestPasswordReset(str(fd, 'email'), await getRequestMeta())
    return { ok: true, message: 'If that address has an account, a reset link is on its way. In this build it is in the development outbox. The link works once and expires in 1 hour.' }
  })
}

export default function ForgotPage() {
  return (
    <>
      <h1 className="text-3xl font-semibold tracking-tight">Forgot your password?</h1>
      <p className="mt-2 text-sm text-ink-2">Enter your email and we will send a link to choose a new one.</p>
      <ActionForm action={forgot} className="mt-6">
        <Input label="Email" name="email" type="email" autoComplete="email" required />
        <SubmitButton className="w-full" pendingLabel="Sending...">Send reset link</SubmitButton>
      </ActionForm>
      <p className="mt-6 text-sm text-ink-2"><Link href="/login" className="underline underline-offset-2">Back to log in</Link> · <Link href="/dev/mail" className="underline underline-offset-2">Development outbox</Link></p>
    </>
  )
}
