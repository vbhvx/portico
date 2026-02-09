'use server'
import { revalidatePath } from 'next/cache'
import { run, str, type ActionState } from '@/lib/server/actions'
import { actionWorkspace } from '@/lib/server/session'
import { confirmDestructive } from '@/lib/server/guards'
import { changeMemberRole, inviteMember, removeMember, revokeInvitation, transferOwnership } from '@/modules/workspaces'

const refresh = (ws: string) => revalidatePath(`/app/w/${ws}/members`)

export async function inviteAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await actionWorkspace(str(fd, 'ws'))
    await inviteMember(ctx, str(fd, 'email'), str(fd, 'role') as 'admin' | 'developer' | 'viewer')
    refresh(ctx.workspace.slug)
    return { ok: true, message: 'Invitation sent. In this build the link is in the development outbox.' }
  })
}
export async function roleAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await actionWorkspace(str(fd, 'ws'))
    await changeMemberRole(ctx, str(fd, 'user_id'), str(fd, 'role') as never)
    refresh(ctx.workspace.slug)
    return { ok: true, message: 'Role changed.' }
  })
}
export async function removeAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx, user } = await actionWorkspace(str(fd, 'ws')).then(async (r) => r)
    await confirmDestructive(user, fd)
    await removeMember(ctx, str(fd, 'user_id'))
    refresh(ctx.workspace.slug)
    return { ok: true, message: 'Removed.' }
  })
}
export async function revokeInviteAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await actionWorkspace(str(fd, 'ws'))
    await revokeInvitation(ctx, str(fd, 'id'))
    refresh(ctx.workspace.slug)
    return { ok: true }
  })
}
export async function transferAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx, user, session } = await actionWorkspace(str(fd, 'ws'))
    await confirmDestructive(user, fd, { stepUp: session })
    await transferOwnership(ctx, str(fd, 'user_id'))
    refresh(ctx.workspace.slug)
    return { ok: true, message: 'Ownership transferred. You are now an admin.' }
  })
}
