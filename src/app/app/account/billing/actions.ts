'use server'
import { revalidatePath } from 'next/cache'
import { run, num, raw, str, type ActionState } from '@/lib/server/actions'
import { actionWorkspace } from '@/lib/server/session'
import { assertCan } from '@/modules/workspaces/rbac'
import { addCard, removeCard, setDefaultCard } from '@/modules/billing'
import { confirmDestructive } from '@/lib/server/guards'

async function owner(fd: FormData) {
  const r = await actionWorkspace(str(fd, 'ws'))
  assertCan(r.ctx, 'billing.manage')
  return r
}
const refresh = () => revalidatePath('/app/account/billing')

export async function addCardAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => { const { ctx, user } = await owner(fd); await addCard(ctx.workspace.id, { number: raw(fd, 'number'), expMonth: num(fd, 'month') ?? 0, expYear: num(fd, 'year') ?? 0 }, { userId: user.id }); refresh(); return { ok: true, message: 'Card added (simulated: only the last four digits are kept).' } })
}
export async function defaultCardAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => { const { ctx, user } = await owner(fd); await setDefaultCard(ctx.workspace.id, str(fd, 'id'), { userId: user.id }); refresh(); return { ok: true } })
}
export async function removeCardAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => { const { ctx, user } = await owner(fd); await confirmDestructive(user, fd); await removeCard(ctx.workspace.id, str(fd, 'id'), { userId: user.id }); refresh(); return { ok: true, message: 'Removed.' } })
}
