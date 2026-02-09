'use server'
import { redirect } from 'next/navigation'
import { run, raw, str, type ActionState } from '@/lib/server/actions'
import { actionUser, clearSessionCookie } from '@/lib/server/session'
import { deactivateAccount, requestAccountDeletion } from '@/modules/workspaces/lifecycle'
import { sendEmailOtp } from '@/modules/identity/mfa'

export async function deactivateAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { user } = await actionUser()
    await deactivateAccount(user, raw(fd, 'password'))
    await clearSessionCookie()
    redirect('/login?deactivated=1')
  })
}
export async function sendDeleteCodeAction(): Promise<ActionState> {
  return run(async () => { const { user } = await actionUser(); await sendEmailOtp(user.id, 'delete your account'); return { ok: true, message: 'Code sent (development outbox).' } })
}
export async function deleteAccountAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { user } = await actionUser()
    await requestAccountDeletion(user, { password: raw(fd, 'password'), code: str(fd, 'code') })
    await clearSessionCookie()
    redirect('/?deleted=1')
  })
}
