'use server'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { run, str, type ActionState } from '@/lib/server/actions'
import { actionUser } from '@/lib/server/session'
import { createThread, replyToThread, setThreadStatus } from '@/modules/inbox'

export async function newThreadAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { user } = await actionUser()
    const t = await createThread(user.id, { subject: str(fd, 'subject'), body: str(fd, 'body'), category: str(fd, 'category'), workspaceId: user.lastWorkspaceId })
    revalidatePath('/app/inbox')
    redirect(`/app/inbox/${t.id}`)
  })
}
export async function replyAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { user } = await actionUser()
    await replyToThread(user.id, str(fd, 'id'), str(fd, 'body'))
    revalidatePath(`/app/inbox/${str(fd, 'id')}`)
    return { ok: true, message: 'Sent.' }
  })
}
export async function statusAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { user } = await actionUser()
    await setThreadStatus(user.id, str(fd, 'id'), str(fd, 'status') === 'closed' ? 'closed' : 'open')
    revalidatePath(`/app/inbox/${str(fd, 'id')}`)
    return { ok: true }
  })
}
