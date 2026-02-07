'use server'
import { redirect } from 'next/navigation'
import { run, str, type ActionState } from '@/lib/server/actions'
import { getAuth, homeFor, safeNext, applyThemePreference } from '@/lib/server/session'
import { completeMfa, sendEmailOtp, type MfaMethod } from '@/modules/identity/mfa'

export async function verifyOtpAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const auth = await getAuth()
    if (!auth) redirect('/login')
    const method = str(fd, 'method') as MfaMethod
    if (!['totp', 'email', 'recovery'].includes(method)) return { ok: false, error: 'Pick a way to verify.' }
    await completeMfa(auth.user.id, auth.session.id, method, str(fd, 'code'))
    await applyThemePreference(auth.user)
    redirect(safeNext(str(fd, 'next'), '') || (await homeFor(auth.user)))
  })
}

export async function sendCodeAction(): Promise<ActionState> {
  return run(async () => {
    const auth = await getAuth()
    if (!auth) redirect('/login')
    await sendEmailOtp(auth.user.id)
    return { ok: true, message: 'Code sent to your email. In this build it is in the development outbox.' }
  })
}
