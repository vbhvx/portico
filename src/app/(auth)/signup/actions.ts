'use server'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { run, str, raw, type ActionState } from '@/lib/server/actions'
import { getRequestMeta, setSessionCookie } from '@/lib/server/session'
import { signup } from '@/modules/identity'

export async function signupAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const plan = str(fd, 'plan')
    const r = await signup({ email: str(fd, 'email'), password: raw(fd, 'password'), displayName: str(fd, 'name'), plan: plan as 'free' | 'team' | 'scale' }, await getRequestMeta())
    await setSessionCookie(r.sessionToken)
    // An invitation the visitor came from is remembered until onboarding is done.
    const invite = str(fd, 'invite')
    if (invite) (await cookies()).set('portico_invite', invite, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 7 * 86_400 })
    redirect('/verify-email')
  })
}
