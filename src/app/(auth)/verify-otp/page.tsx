import { redirect } from 'next/navigation'
import { getAuth, homeFor } from '@/lib/server/session'
import { safeNext } from '@/lib/utils'
import { OtpForm } from './otp-form'
import { sendCodeAction, verifyOtpAction } from './actions'

export const metadata = { title: 'Two-factor check' }

export default async function VerifyOtpPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const auth = await getAuth()
  if (!auth) redirect('/login')
  if (!auth.session.mfaPending) redirect(await homeFor(auth.user))
  const { next } = await searchParams
  return (
    <>
      <h1 className="text-3xl font-semibold tracking-tight">One more step</h1>
      <p className="mt-2 text-sm text-ink-2">Your password was right. Confirm it is you with a second factor.</p>
      <OtpForm verify={verifyOtpAction} send={sendCodeAction} next={next ? safeNext(next, '') : ''} totp={auth.user.totpEnabled} email={auth.user.emailOtpEnabled} />
    </>
  )
}
