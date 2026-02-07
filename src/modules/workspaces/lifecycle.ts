import { tx as run, read, type Tx } from '@/lib/db'
import { DomainError } from '@/lib/errors'
import { append } from '@/modules/audit'
import { confirmCredential, revokeAllSessions, requireRecentAuth, type SessionInfo, type User } from '@/modules/identity'
import { verifyEmailOtpForUser } from '@/modules/identity/mfa'
import { publishSnapshot, publishTombstone } from '@/modules/config/snapshot'
import type { WsCtx } from './index'

async function republish(tx: Tx, workspaceId: string, userId: string | null, reason: string) {
  const envs = await tx.rows<{ id: string }>(`SELECT id FROM environments WHERE workspace_id = $1`, [workspaceId])
  for (const e of envs) await publishSnapshot(tx, e.id, { reason, userId })
}

/** Deactivation takes the owner's gateways offline (their keys stop working) without touching the data. */
export async function suspendOwnedWorkspaces(tx: Tx, userId: string) {
  const ws = await tx.rows<{ id: string }>(`UPDATE workspaces SET status = 'suspended' WHERE owner_id = $1 AND status = 'active' RETURNING id`, [userId])
  for (const w of ws) await republish(tx, w.id, userId, 'owner deactivated')
}

export async function resumeOwnedWorkspaces(tx: Tx, userId: string) {
  const ws = await tx.rows<{ id: string }>(`UPDATE workspaces SET status = 'active' WHERE owner_id = $1 AND status = 'suspended' RETURNING id`, [userId])
  for (const w of ws) await republish(tx, w.id, userId, 'owner reactivated')
}

export async function deactivateAccount(user: User, password: string) {
  await confirmCredential(user, password, 'deactivate')
  await run(async (tx) => {
    await tx.query(`UPDATE users SET status = 'deactivated', deactivated_at = now() WHERE id = $1 AND status = 'active'`, [user.id])
    await tx.query(`UPDATE management_tokens SET revoked_at = now() WHERE created_by = $1 AND revoked_at IS NULL`, [user.id])
    await suspendOwnedWorkspaces(tx, user.id)
    await revokeAllSessions(tx, user.id)
    await append(tx, { actorUserId: user.id, action: 'account.deactivated' })
  })
}

/** Removes a workspace and everything in it. A tombstone version is published first so gateways unload it. */
export async function purgeWorkspace(tx: Tx, workspaceId: string) {
  const envs = await tx.rows<{ id: string }>(`SELECT id FROM environments WHERE workspace_id = $1`, [workspaceId])
  for (const e of envs) {
    await publishTombstone(tx, e.id)
    await tx.query(`DELETE FROM request_events WHERE environment_id = $1`, [e.id])
  }
  await tx.query(`DELETE FROM audit_logs WHERE workspace_id = $1`, [workspaceId])
  await tx.query(`DELETE FROM notifications WHERE workspace_id = $1`, [workspaceId])
  await tx.query(`DELETE FROM threads WHERE workspace_id = $1`, [workspaceId])
  await tx.query(`DELETE FROM idempotency_keys WHERE workspace_id = $1`, [workspaceId])
  await tx.query(`DELETE FROM workspaces WHERE id = $1`, [workspaceId])
}

export async function deleteWorkspace(ctx: WsCtx, user: User, session: SessionInfo, input: { password: string; confirmName: string }) {
  if (ctx.role !== 'owner') throw new DomainError('FORBIDDEN', 'Only the owner can delete a workspace.')
  requireRecentAuth(session)
  if (input.confirmName.trim() !== ctx.workspace.name) throw new DomainError('VALIDATION', 'Type the workspace name exactly to confirm.', { field: 'confirmName' })
  await confirmCredential(user, input.password, 'delete-workspace')
  await run(async (tx) => {
    await append(tx, { actorUserId: user.id, action: 'workspace.deleted', targetType: 'workspace', targetId: ctx.workspace.id, diff: { name: ctx.workspace.name, slug: ctx.workspace.slug } })
    await purgeWorkspace(tx, ctx.workspace.id)
    await tx.query(`UPDATE users SET last_workspace_id = NULL WHERE last_workspace_id = $1`, [ctx.workspace.id])
  })
}

export interface DeletionPlan {
  willDelete: { id: string; name: string }[]
  blocked: { id: string; name: string; slug: string; members: number }[]
  willLeave: { id: string; name: string }[]
}

export async function deletionPlan(userId: string): Promise<DeletionPlan> {
  const rows = await read((tx) => tx.rows<any>(
    `SELECT w.id, w.name, w.slug, m.role, (SELECT count(*)::int FROM workspace_members x WHERE x.workspace_id = w.id) AS members
       FROM workspace_members m JOIN workspaces w ON w.id = m.workspace_id WHERE m.user_id = $1`, [userId]))
  const plan: DeletionPlan = { willDelete: [], blocked: [], willLeave: [] }
  for (const r of rows) {
    if (r.role !== 'owner') plan.willLeave.push({ id: r.id, name: r.name })
    else if (r.members <= 1) plan.willDelete.push({ id: r.id, name: r.name })
    else plan.blocked.push({ id: r.id, name: r.name, slug: r.slug, members: r.members })
  }
  return plan
}

/** Strips the person out of the data that outlives them (audit rows keep the action, not the identity). */
async function purgeUserRow(tx: Tx, userId: string) {
  await tx.query(`UPDATE audit_logs SET actor_user_id = NULL, actor_label = 'deleted user' WHERE actor_user_id = $1`, [userId])
  await tx.query(`DELETE FROM users WHERE id = $1`, [userId])
}

/**
 * Permanent deletion: password plus an emailed code, then a purge of the account and of every workspace it solely owns
 * (clients and keys included). Cannot be undone. Ownership of shared workspaces must be transferred first.
 */
export async function requestAccountDeletion(user: User, input: { password: string; code: string }) {
  await confirmCredential(user, input.password, 'delete-account')
  if (!input.code.trim()) throw new DomainError('VALIDATION', 'Enter the code we emailed you.', { field: 'code' })
  if (!(await verifyEmailOtpForUser(user.id, input.code))) throw new DomainError('UNAUTHENTICATED', 'That code is not valid or has expired.', { field: 'code' })
  const plan = await deletionPlan(user.id)
  if (plan.blocked.length) throw new DomainError('LAST_OWNER', `Transfer ownership of ${plan.blocked.map((b) => b.name).join(', ')} before deleting your account.`, { blocked: plan.blocked })
  await run(async (tx) => {
    // Queue first (sessions gone, status flipped), then purge in the same transaction.
    await tx.query(`UPDATE users SET status = 'pending_delete', delete_after = now() WHERE id = $1`, [user.id])
    await revokeAllSessions(tx, user.id)
    for (const w of plan.willDelete) await purgeWorkspace(tx, w.id)
    await tx.query(`DELETE FROM workspace_members WHERE user_id = $1`, [user.id])
    await purgeUserRow(tx, user.id)
  })
  return plan
}

/** Worker job: accounts deactivated for more than 30 days are purged like a deletion. Returns how many. */
export async function purgeLapsedAccounts(): Promise<number> {
  const rows = await read((tx) => tx.rows<{ id: string }>(`SELECT id FROM users WHERE (status = 'deactivated' AND deactivated_at < now() - interval '30 days') OR (status = 'pending_delete' AND delete_after < now())`))
  let n = 0
  for (const r of rows) {
    const plan = await deletionPlan(r.id)
    await run(async (tx) => {
      for (const w of plan.willDelete) await purgeWorkspace(tx, w.id)
      // Shared workspaces: ownership passes to the longest-standing admin, or the workspace is deleted when nobody is left.
      for (const b of plan.blocked) {
        const next = await tx.one<{ user_id: string }>(`SELECT user_id FROM workspace_members WHERE workspace_id = $1 AND user_id <> $2 ORDER BY (role = 'admin') DESC, created_at LIMIT 1`, [b.id, r.id])
        if (!next) { await purgeWorkspace(tx, b.id); continue }
        await tx.query(`UPDATE workspace_members SET role = 'owner' WHERE workspace_id = $1 AND user_id = $2`, [b.id, next.user_id])
        await tx.query(`UPDATE workspaces SET owner_id = $2, status = 'active' WHERE id = $1`, [b.id, next.user_id])
        await republish(tx, b.id, null, 'owner account purged')
      }
      await tx.query(`DELETE FROM workspace_members WHERE user_id = $1`, [r.id])
      await purgeUserRow(tx, r.id)
    })
    n++
  }
  return n
}
