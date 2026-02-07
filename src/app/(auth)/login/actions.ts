'use server'
import { redirect } from 'next/navigation'
import { run, str, raw, type ActionState } from '@/lib/server/actions'
import { applyThemePreference, getRequestMeta, homeFor, safeNext, setSessionCookie } from '@/lib/server/session'
import { getUserById, login } from '@/modules/identity'

export async function loginAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const next = safeNext(str(fd, 'next'), '')
    const r = await login({ email: str(fd, 'email'), password: raw(fd, 'password'), reactivate: fd.get('reactivate') === '1' }, await getRequestMeta())
    await setSessionCookie(r.sessionToken)
    if (r.outcome === 'mfa_required') redirect(next ? `/verify-otp?next=${encodeURIComponent(next)}` : '/verify-otp')
    const user = (await getUserById(r.userId))!
    await applyThemePreference(user)
    // Back to what they first tried to open; otherwise the last workspace, or onboarding when it is unfinished.
    redirect(next || (await homeFor(user)))
  })
}
