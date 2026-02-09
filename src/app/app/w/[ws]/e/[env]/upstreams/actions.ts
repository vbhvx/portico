'use server'
import { revalidatePath } from 'next/cache'
import { run, num, str, bool, type ActionState } from '@/lib/server/actions'
import { actionEnv } from '@/lib/server/session'
import { confirmDestructive } from '@/lib/server/guards'
import { checkUpstreamHealth, createUpstream, deleteUpstream, updateUpstream } from '@/modules/config/upstreams'

const body = (fd: FormData) => ({ name: str(fd, 'name'), base_url: str(fd, 'base_url'), connect_timeout_ms: num(fd, 'connect_timeout_ms'), tls_verify: bool(fd, 'tls_verify'), health_path: str(fd, 'health_path') || null })

export async function createUpstreamAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await actionEnv(str(fd, 'ws'), str(fd, 'env'))
    await createUpstream(ctx, body(fd))
    revalidatePath(`/app/w/${ctx.workspace.slug}/e/${ctx.env.name}/upstreams`)
    return { ok: true, message: 'Upstream registered. The gateway picks it up within 5 seconds.' }
  })
}

export async function updateUpstreamAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await actionEnv(str(fd, 'ws'), str(fd, 'env'))
    await updateUpstream(ctx, str(fd, 'id'), body(fd))
    revalidatePath(`/app/w/${ctx.workspace.slug}/e/${ctx.env.name}/upstreams`)
    return { ok: true, message: 'Saved.' }
  })
}

export async function deleteUpstreamAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx, user } = await actionEnv(str(fd, 'ws'), str(fd, 'env'))
    await confirmDestructive(user, fd, { name: str(fd, 'expected') })
    await deleteUpstream(ctx, str(fd, 'id'))
    revalidatePath(`/app/w/${ctx.workspace.slug}/e/${ctx.env.name}/upstreams`)
    return { ok: true, message: 'Deleted.' }
  })
}

export async function checkHealthAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await actionEnv(str(fd, 'ws'), str(fd, 'env'))
    const state = await checkUpstreamHealth(ctx.env.id, str(fd, 'id'))
    revalidatePath(`/app/w/${ctx.workspace.slug}/e/${ctx.env.name}/upstreams`)
    return { ok: true, message: `Health: ${state}.` }
  })
}
