'use server'
import { revalidatePath } from 'next/cache'
import { run, str, type ActionState } from '@/lib/server/actions'
import { actionWorkspace } from '@/lib/server/session'
import { assertCan } from '@/modules/workspaces/rbac'
import { cancelSubscription, changePlan, resumeSubscription } from '@/modules/billing'

async function owner(fd: FormData) { const r = await actionWorkspace(str(fd, 'ws')); assertCan(r.ctx, 'billing.manage'); return r }
const refresh = () => { revalidatePath('/app/account/subscription'); revalidatePath('/app/account/billing') }

export async function changePlanAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx, user } = await owner(fd)
    const r = await changePlan(ctx.workspace.id, str(fd, 'plan'), { userId: user.id })
    refresh()
    return { ok: true, message: r.effective === 'now' ? 'Plan changed. New limits apply now (simulated invoice created).' : 'Downgrade scheduled for the end of the billing period.' }
  })
}
export async function cancelAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => { const { ctx, user } = await owner(fd); await cancelSubscription(ctx.workspace.id, { userId: user.id }); refresh(); return { ok: true, message: 'Will cancel at the end of the period.' } })
}
export async function resumeAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => { const { ctx, user } = await owner(fd); await resumeSubscription(ctx.workspace.id, { userId: user.id }); refresh(); return { ok: true, message: 'Resumed.' } })
}
