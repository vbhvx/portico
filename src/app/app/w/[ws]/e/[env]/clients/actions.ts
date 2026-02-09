'use server'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { run, num, list, str, bool, type ActionState } from '@/lib/server/actions'
import { actionEnv } from '@/lib/server/session'
import { confirmDestructive } from '@/lib/server/guards'
import { createClient, exchangeKeyForToken, issueKey, revokeAllKeys, revokeKey, rotateKey, setClientStatus, updateClient } from '@/modules/config/clients'

const refresh = (ws: string, env: string) => revalidatePath(`/app/w/${ws}/e/${env}/clients`, 'layout')

export async function createClientAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await actionEnv(str(fd, 'ws'), str(fd, 'env'))
    const c = await createClient(ctx, { name: str(fd, 'name'), plan_tier: str(fd, 'plan_tier') || 'standard', scopes: list(fd, 'scopes') })
    refresh(ctx.workspace.slug, ctx.env.name)
    if (bool(fd, 'issue_key')) {
      const k = await issueKey(ctx, c.id)
      return { ok: true, message: 'Client created with its first key.', data: { key: k.plaintext, last4: k.last4, note: `First key for ${str(fd, 'name')}. Send it as: Authorization: Bearer <key>.`, client_id: c.id } }
    }
    redirect(`/app/w/${ctx.workspace.slug}/e/${ctx.env.name}/clients/${c.id}`)
  })
}

export async function updateClientAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await actionEnv(str(fd, 'ws'), str(fd, 'env'))
    await updateClient(ctx, str(fd, 'id'), { name: str(fd, 'name'), plan_tier: str(fd, 'plan_tier') || 'standard', scopes: list(fd, 'scopes') })
    refresh(ctx.workspace.slug, ctx.env.name)
    return { ok: true, message: 'Saved. Scope changes reach the gateway within 5 seconds.' }
  })
}

export async function setStatusAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx, user } = await actionEnv(str(fd, 'ws'), str(fd, 'env'))
    const status = str(fd, 'status') as 'active' | 'suspended' | 'revoked'
    if (status === 'revoked') await confirmDestructive(user, fd, { name: str(fd, 'expected') })
    await setClientStatus(ctx, str(fd, 'id'), status)
    refresh(ctx.workspace.slug, ctx.env.name)
    return { ok: true, message: status === 'active' ? 'Client reactivated.' : status === 'suspended' ? 'Client suspended: its keys are refused with client_suspended.' : 'Client revoked.' }
  })
}

export async function issueKeyAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await actionEnv(str(fd, 'ws'), str(fd, 'env'))
    const k = await issueKey(ctx, str(fd, 'id'), { label: str(fd, 'label') })
    refresh(ctx.workspace.slug, ctx.env.name)
    return { ok: true, message: 'Key issued.', data: { key: k.plaintext, last4: k.last4 } }
  })
}

export async function rotateKeyAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await actionEnv(str(fd, 'ws'), str(fd, 'env'))
    const grace = num(fd, 'grace_minutes') ?? 15
    const k = await rotateKey(ctx, str(fd, 'key_id'), grace)
    refresh(ctx.workspace.slug, ctx.env.name)
    return { ok: true, message: 'Rotated.', data: { key: k.plaintext, last4: k.last4, note: `The old key keeps working for ${grace} more minute${grace === 1 ? '' : 's'}, then stops.` } }
  })
}

export async function revokeKeyAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx, user } = await actionEnv(str(fd, 'ws'), str(fd, 'env'))
    await confirmDestructive(user, fd)
    await revokeKey(ctx, str(fd, 'key_id'))
    refresh(ctx.workspace.slug, ctx.env.name)
    return { ok: true, message: 'Revoked. Gateways reject it within 5 seconds.' }
  })
}

export async function revokeAllKeysAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx, user, session } = await actionEnv(str(fd, 'ws'), str(fd, 'env'))
    await confirmDestructive(user, fd, { name: ctx.env.name, stepUp: session })
    const r = await revokeAllKeys(ctx)
    refresh(ctx.workspace.slug, ctx.env.name)
    return { ok: true, message: `Revoked ${r.revoked} key(s).` }
  })
}

export async function exchangeTokenAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const t = await exchangeKeyForToken(str(fd, 'key'), str(fd, 'scope') || undefined)
    return { ok: true, message: `Token issued, valid for ${t.expires_in / 60} minutes.`, data: { token: t.access_token, scope: t.scope } }
  })
}
