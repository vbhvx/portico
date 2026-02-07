import Link from 'next/link'
import { ActionForm, SubmitButton } from '@/components/ui/form'
import { buttonClass } from '@/components/ui/button'
import { isDomainError } from '@/lib/errors'
import { getAuth, homeFor } from '@/lib/server/session'
import { verifyEmail } from '@/modules/identity'
import { resendAction } from './actions'

export const metadata = { title: 'Verify your email' }
export const dynamic = 'force-dynamic'

export default async function VerifyEmailPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams
  const auth = await getAuth()
  if (token) {
    let outcome: { ok: true; kind: 'verified' | 'changed' } | { ok: false; message: string }
    try { outcome = { ok: true, kind: (await verifyEmail(token)).kind } } catch (e) { outcome = { ok: false, message: isDomainError(e) ? e.message : 'Something went wrong.' } }
    const dest = auth && !auth.session.mfaPending ? await homeFor(auth.user) : '/login'
    return outcome.ok ? (
      <>
        <h1 className="text-3xl font-semibold tracking-tight">{outcome.kind === 'changed' ? 'Email changed' : 'Email verified'}</h1>
        <p className="mt-3 text-ink-2">{outcome.kind === 'changed' ? 'Use the new address the next time you log in.' : 'You can now create clients and issue keys.'}</p>
        <Link href={dest} className={buttonClass('primary', 'md', 'mt-6')}>{auth ? 'Continue' : 'Log in'}</Link>
      </>
    ) : (
      <>
        <h1 className="text-3xl font-semibold tracking-tight">This link did not work</h1>
        <p role="alert" className="mt-3 text-ink-2">{outcome.message}</p>
        <Link href={auth ? '/verify-email' : '/login'} className={buttonClass('secondary', 'md', 'mt-6')}>{auth ? 'Request a new link' : 'Log in to request one'}</Link>
      </>
    )
  }
  return (
    <>
      <h1 className="text-3xl font-semibold tracking-tight">Check your inbox</h1>
      <p className="mt-3 text-ink-2">{auth ? <>We sent a confirmation link to <strong className="text-ink">{auth.user.email}</strong>. It works once and expires in 24 hours.</> : 'Log in to resend your confirmation link.'}</p>
      <p className="mt-3 text-sm text-ink-2">This build sends no real email. Open the <Link href="/dev/mail" className="underline underline-offset-2">development outbox</Link> to find the link.</p>
      {auth ? (
        <>
          {auth.user.emailVerified && <p role="status" className="mt-4 rounded-md border border-ok/40 bg-ok-soft px-3 py-2 text-sm text-ok">This address is already verified.</p>}
          <ActionForm action={resendAction} className="mt-6"><SubmitButton variant="secondary">Resend the link</SubmitButton></ActionForm>
          <Link href={await homeFor(auth.user)} className={buttonClass('primary', 'md', 'mt-4 w-full')}>Continue to setup</Link>
          <p className="mt-2 text-xs text-muted">You can set up now. Creating clients and keys waits until the email is verified.</p>
        </>
      ) : <Link href="/login" className={buttonClass('primary', 'md', 'mt-6')}>Log in</Link>}
    </>
  )
}
