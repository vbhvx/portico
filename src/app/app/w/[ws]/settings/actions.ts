'use server'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { run, str, type ActionState } from '@/lib/server/actions'
import { actionWorkspace } from '@/lib/server/session'
import { deleteWorkspace } from '@/modules/workspaces/lifecycle'
import { renameWorkspace } from '@/modules/workspaces'

export async function renameAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await actionWorkspace(str(fd, 'ws'))
    await renameWorkspace(ctx, str(fd, 'name'))
    revalidatePath('/app', 'layout')
    return { ok: true, message: 'Renamed.' }
  })
}

export async function deleteWorkspaceAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx, user, session } = await actionWorkspace(str(fd, 'ws'))
    await deleteWorkspace(ctx, user, session, { password: String(fd.get('password') ?? ''), confirmName: str(fd, 'confirmName') })
    redirect('/app')
  })
}
