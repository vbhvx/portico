'use server'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { run, str, type ActionState } from '@/lib/server/actions'
import { actionEnv } from '@/lib/server/session'
import { confirmDestructive } from '@/lib/server/guards'
import { routeFromForm } from '@/components/app/route-form'
import { createRoute, deleteRoute, setRouteEnabled, updateRoute } from '@/modules/config/routes'

export async function createRouteAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await actionEnv(str(fd, 'ws'), str(fd, 'env'))
    const r = await createRoute(ctx, routeFromForm(fd))
    revalidatePath(`/app/w/${ctx.workspace.slug}/e/${ctx.env.name}/routes`)
    redirect(`/app/w/${ctx.workspace.slug}/e/${ctx.env.name}/routes/${r.id}?created=1`)
  })
}

export async function updateRouteAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await actionEnv(str(fd, 'ws'), str(fd, 'env'))
    await updateRoute(ctx, str(fd, 'id'), routeFromForm(fd), str(fd, 'etag'))
    revalidatePath(`/app/w/${ctx.workspace.slug}/e/${ctx.env.name}/routes`, 'layout')
    return { ok: true, message: 'Saved. The gateway applies it within 5 seconds; watch the indicator above.' }
  })
}

export async function toggleRouteAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await actionEnv(str(fd, 'ws'), str(fd, 'env'))
    await setRouteEnabled(ctx, str(fd, 'id'), str(fd, 'enable') === '1')
    revalidatePath(`/app/w/${ctx.workspace.slug}/e/${ctx.env.name}/routes`, 'layout')
    return { ok: true }
  })
}

export async function deleteRouteAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx, user } = await actionEnv(str(fd, 'ws'), str(fd, 'env'))
    await confirmDestructive(user, fd, { name: str(fd, 'expected') })
    await deleteRoute(ctx, str(fd, 'id'))
    redirect(`/app/w/${ctx.workspace.slug}/e/${ctx.env.name}/routes`)
  })
}
