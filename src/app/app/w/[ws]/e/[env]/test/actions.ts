'use server'
import { run, str, type ActionState } from '@/lib/server/actions'
import { actionEnv } from '@/lib/server/session'
import { append } from '@/modules/audit'
import { tx } from '@/lib/db'
import { markChecklist } from '@/modules/onboarding'
import { sendTest } from '@/modules/tester'

export async function sendTestAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx, user } = await actionEnv(str(fd, 'ws'), str(fd, 'env'))
    const r = await sendTest(ctx, { method: str(fd, 'method'), path: str(fd, 'path'), credential: str(fd, 'credential') || null, body: str(fd, 'body') || null })
    await tx((t) => append(t, { workspaceId: ctx.workspace.id, actorUserId: user.id, action: 'tester.sent', targetType: 'environment', targetId: ctx.env.id, diff: { method: str(fd, 'method'), path: str(fd, 'path'), status: r.status } }))
    if (r.reachable) await markChecklist(user.id, 'tested')
    return { ok: r.reachable, error: r.error, message: r.reachable ? `Gateway answered ${r.status} in ${r.durationMs} ms.` : undefined, data: r as unknown as Record<string, unknown> }
  })
}
