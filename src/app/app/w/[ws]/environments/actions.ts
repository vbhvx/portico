'use server'
import { revalidatePath } from 'next/cache'
import { run, str, type ActionState } from '@/lib/server/actions'
import { actionEnv } from '@/lib/server/session'
import { confirmDestructive } from '@/lib/server/guards'
import { rotateSigningKey, setLimiterFailureMode } from '@/modules/workspaces'

export async function limiterModeAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await actionEnv(str(fd, 'ws'), str(fd, 'env'))
    await setLimiterFailureMode(ctx, str(fd, 'mode') === 'fail_closed' ? 'fail_closed' : 'fail_open')
    revalidatePath(`/app/w/${ctx.workspace.slug}/environments`)
    return { ok: true, message: 'Saved.' }
  })
}

export async function rotateSigningAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx, user } = await actionEnv(str(fd, 'ws'), str(fd, 'env'))
    await confirmDestructive(user, fd)
    await rotateSigningKey(ctx)
    return { ok: true, message: 'Signing key rotated. Access tokens issued before now stop working.' }
  })
}
