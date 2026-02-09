'use server'
import { redirect } from 'next/navigation'
import { run, type ActionState } from '@/lib/server/actions'
import { actionUser, clearSessionCookie } from '@/lib/server/session'
import { resendVerification } from '@/modules/identity'

export async function logoutAction() {
  await clearSessionCookie()
  redirect('/login')
}

export async function resendVerificationAction(): Promise<ActionState> {
  return run(async () => {
    const { user } = await actionUser()
    await resendVerification(user.id)
    return { ok: true, message: 'Sent. Find the link in the development outbox.' }
  })
}
