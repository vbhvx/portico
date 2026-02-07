'use server'
import { run, type ActionState } from '@/lib/server/actions'
import { actionUser } from '@/lib/server/session'
import { resendVerification } from '@/modules/identity'

export async function resendAction(_p?: ActionState, _fd?: FormData): Promise<ActionState> {
  return run(async () => {
    const { user } = await actionUser()
    if (user.emailVerified) return { ok: true, message: 'Your email is already verified.' }
    await resendVerification(user.id)
    return { ok: true, message: 'Sent. The link is in the development outbox.' }
  })
}
