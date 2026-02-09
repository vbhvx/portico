'use server'
import { revalidatePath } from 'next/cache'
import { run, num, str, type ActionState } from '@/lib/server/actions'
import { actionEnv } from '@/lib/server/session'
import { confirmDestructive } from '@/lib/server/guards'
import { deleteQuota, deleteRatePolicy, setQuota, setRatePolicy } from '@/modules/config/policies'

const refresh = (ws: string, env: string) => revalidatePath(`/app/w/${ws}/e/${env}/limits`, 'layout')

export async function setRateAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await actionEnv(str(fd, 'ws'), str(fd, 'env'))
    const per = str(fd, 'per') === 'second' ? 1 : str(fd, 'per') === 'hour' ? 3600 : 60
    await setRatePolicy(ctx, { scope: str(fd, 'scope'), client_id: str(fd, 'client_id') || null, route_id: str(fd, 'route_id') || null, limit: num(fd, 'limit'), window_seconds: per, burst: num(fd, 'burst') ?? null })
    refresh(ctx.workspace.slug, ctx.env.name)
    return { ok: true, message: 'Limit saved. The lowest applicable limit decides, within 5 seconds.' }
  })
}

export async function deleteRateAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx, user } = await actionEnv(str(fd, 'ws'), str(fd, 'env'))
    await confirmDestructive(user, fd)
    await deleteRatePolicy(ctx, str(fd, 'id'))
    refresh(ctx.workspace.slug, ctx.env.name)
    return { ok: true, message: 'Removed.' }
  })
}

export async function setQuotaAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await actionEnv(str(fd, 'ws'), str(fd, 'env'))
    await setQuota(ctx, { client_id: str(fd, 'client_id') || null, route_id: str(fd, 'route_id') || null, period: str(fd, 'period'), max_requests: num(fd, 'max_requests') })
    refresh(ctx.workspace.slug, ctx.env.name)
    return { ok: true, message: 'Quota saved.' }
  })
}

export async function deleteQuotaAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx, user } = await actionEnv(str(fd, 'ws'), str(fd, 'env'))
    await confirmDestructive(user, fd)
    await deleteQuota(ctx, str(fd, 'id'))
    refresh(ctx.workspace.slug, ctx.env.name)
    return { ok: true, message: 'Removed.' }
  })
}
