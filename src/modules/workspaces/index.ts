import { newId } from '@/lib/ids'
import { tx as run, read, isUniqueViolation, type Tx } from '@/lib/db'
import { encrypt, hashToken, randomToken } from '@/lib/crypto'
import { DomainError, planLimit } from '@/lib/errors'
import { generateSigningKeyPair } from '@/lib/keys'
import { slugify } from '@/lib/utils'
import { append } from '@/modules/audit'
import { inviteMail, send } from '@/modules/mail'
import { publishSnapshot } from '@/modules/config/snapshot'
import { startSubscription } from '@/modules/billing'
import { notify } from '@/modules/notifications'
import { assertCan, type Authz, type EnvKind, type Role } from './rbac'

export interface Workspace { id: string; slug: string; name: string; planId: string; status: 'active' | 'suspended' | 'pending_delete'; ownerId: string; createdAt: Date }
export interface Environment { id: string; workspaceId: string; name: EnvKind; kind: EnvKind; configVersion: number; onLimiterFailure: 'fail_open' | 'fail_closed' }

export interface Actor { userId: string | null; label: string; ip?: string }
export interface WsCtx extends Authz { actor: Actor; workspace: Workspace; tokenScopes?: string[] }
export interface EnvCtx extends WsCtx { env: Environment }

const mapWs = (r: any): Workspace => ({ id: r.id, slug: r.slug, name: r.name, planId: r.plan_id, status: r.status, ownerId: r.owner_id, createdAt: r.created_at })
const mapEnv = (r: any): Environment => ({ id: r.id, workspaceId: r.workspace_id, name: r.name, kind: r.kind, configVersion: Number(r.config_version), onLimiterFailure: r.on_limiter_failure })

const RESERVED = new Set(['app', 'api', 'www', 'admin', 'docs', 'gw', 'login', 'signup', 'new', 'portico', 'support', 'status', 'internal', 'dev', 'w', 'e'])

export function validateSlug(slug: string) {
  if (!/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(slug)) throw new DomainError('VALIDATION', 'Use 3 to 40 lowercase letters, numbers or hyphens.', { field: 'slug' })
  if (RESERVED.has(slug)) throw new DomainError('VALIDATION', 'That name is reserved. Pick another.', { field: 'slug' })
}

// ------------------------------------------------------------------ creation

export async function createWorkspace(userId: string, input: { name: string; slug?: string; planId?: string; firstEnvironment?: EnvKind }, meta: { ip?: string } = {}) {
  const name = input.name.trim()
  if (!name || name.length > 60) throw new DomainError('VALIDATION', 'Workspace name must be 1 to 60 characters.', { field: 'name' })
  const slug = (input.slug?.trim() || slugify(name))
  validateSlug(slug)
  const id = newId('wsp')
  const planId = input.planId && ['free', 'team', 'scale'].includes(input.planId) ? input.planId : 'free'
  try {
    return await run(async (tx) => {
      await tx.query(`INSERT INTO workspaces (id, slug, name, owner_id, plan_id) VALUES ($1,$2,$3,$4,'free')`, [id, slug, name, userId])
      await tx.query(`INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1,$2,'owner')`, [id, userId])
      const envIds: Record<string, string> = {}
      for (const kind of ['production', 'staging'] as const) {
        const { privatePem, publicPem } = generateSigningKeyPair()
        const eid = newId('env')
        envIds[kind] = eid
        await tx.query(`INSERT INTO environments (id, workspace_id, name, kind, signing_key_enc, public_key) VALUES ($1,$2,$3,$3,$4,$5)`, [eid, id, kind, encrypt(privatePem), publicPem])
      }
      await startSubscription(tx, id, 'free')
      if (planId !== 'free') await startSubscription(tx, id, planId, { simulateCard: true })
      for (const eid of Object.values(envIds)) await publishSnapshot(tx, eid, { reason: 'workspace created', userId })
      await tx.query(`UPDATE users SET last_workspace_id = $2 WHERE id = $1`, [userId, id])
      await append(tx, { workspaceId: id, actorUserId: userId, action: 'workspace.created', targetType: 'workspace', targetId: id, diff: { slug, plan: planId }, ip: meta.ip })
      return { id, slug, environments: envIds }
    })
  } catch (e) {
    if (isUniqueViolation(e)) throw new DomainError('CONFLICT', 'That workspace address is taken. Try another.', { field: 'slug' })
    throw e
  }
}

// ------------------------------------------------------------------ resolving context

export interface WorkspaceSummary extends Workspace { role: Role }

export async function listWorkspacesForUser(userId: string): Promise<WorkspaceSummary[]> {
  const rows = await read((tx) => tx.rows(
    `SELECT w.*, m.role FROM workspace_members m JOIN workspaces w ON w.id = m.workspace_id WHERE m.user_id = $1 AND w.status <> 'pending_delete' ORDER BY w.created_at`, [userId]))
  return rows.map((r) => ({ ...mapWs(r), role: r.role }))
}

/** A non-member and a missing workspace are the same NOT_FOUND, so slugs cannot be probed. */
export async function resolveWorkspace(user: { id: string; displayName: string }, slug: string, meta: { ip?: string } = {}): Promise<WsCtx> {
  const r = await read((tx) => tx.one(`SELECT w.*, m.role FROM workspaces w JOIN workspace_members m ON m.workspace_id = w.id AND m.user_id = $2 WHERE w.slug = $1 AND w.status <> 'pending_delete'`, [slug, user.id]))
  if (!r) throw new DomainError('NOT_FOUND', 'Workspace not found.')
  return { actor: { userId: user.id, label: user.displayName, ip: meta.ip }, workspace: mapWs(r), role: r.role }
}

export async function resolveEnv(ctx: WsCtx, envName: string): Promise<EnvCtx> {
  const r = await read((tx) => tx.one(`SELECT * FROM environments WHERE workspace_id = $1 AND name = $2`, [ctx.workspace.id, envName]))
  if (!r) throw new DomainError('NOT_FOUND', 'Environment not found.')
  const env = mapEnv(r)
  return { ...ctx, env }
}

export async function listEnvironments(workspaceId: string): Promise<(Environment & { nodes: { total: number; applied: number } })[]> {
  return read(async (tx) => {
    const envs = await tx.rows(`SELECT * FROM environments WHERE workspace_id = $1 ORDER BY name DESC`, [workspaceId])
    const nodes = await tx.rows(`SELECT applied FROM gateway_nodes WHERE last_heartbeat_at > now() - interval '30 seconds'`)
    return envs.map((e) => ({
      ...mapEnv(e),
      nodes: { total: nodes.length, applied: nodes.filter((n) => Number(n.applied?.[e.id] ?? 0) >= Number(e.config_version)).length },
    }))
  })
}

export async function setLimiterFailureMode(ctx: EnvCtx, mode: 'fail_open' | 'fail_closed') {
  assertCan(ctx, 'workspace.settings')
  await run(async (tx) => {
    await tx.query(`UPDATE environments SET on_limiter_failure = $2 WHERE id = $1`, [ctx.env.id, mode])
    await publishSnapshot(tx, ctx.env.id, { reason: 'limiter failure mode', userId: ctx.actor.userId })
    await append(tx, { workspaceId: ctx.workspace.id, actorUserId: ctx.actor.userId, action: 'environment.updated', targetType: 'environment', targetId: ctx.env.id, diff: { on_limiter_failure: mode }, ip: ctx.actor.ip })
  })
}

export async function rotateSigningKey(ctx: EnvCtx) {
  assertCan(ctx, 'workspace.settings')
  const { privatePem, publicPem } = generateSigningKeyPair()
  await run(async (tx) => {
    await tx.query(`UPDATE environments SET signing_key_enc = $2, public_key = $3 WHERE id = $1`, [ctx.env.id, encrypt(privatePem), publicPem])
    await publishSnapshot(tx, ctx.env.id, { reason: 'signing key rotated', userId: ctx.actor.userId })
    await append(tx, { workspaceId: ctx.workspace.id, actorUserId: ctx.actor.userId, action: 'environment.signing_key_rotated', targetType: 'environment', targetId: ctx.env.id, ip: ctx.actor.ip })
  })
}

// ------------------------------------------------------------------ settings

export async function renameWorkspace(ctx: WsCtx, name: string) {
  assertCan(ctx, 'workspace.settings')
  const n = name.trim()
  if (!n || n.length > 60) throw new DomainError('VALIDATION', 'Workspace name must be 1 to 60 characters.', { field: 'name' })
  await run(async (tx) => {
    await tx.query(`UPDATE workspaces SET name = $2 WHERE id = $1`, [ctx.workspace.id, n])
    await append(tx, { workspaceId: ctx.workspace.id, actorUserId: ctx.actor.userId, action: 'workspace.renamed', targetType: 'workspace', targetId: ctx.workspace.id, diff: { from: ctx.workspace.name, to: n }, ip: ctx.actor.ip })
  })
}

// ------------------------------------------------------------------ members

export interface MemberRow { userId: string; name: string; email: string; role: Role; joinedAt: Date }

export async function listMembers(workspaceId: string): Promise<MemberRow[]> {
  const rows = await read((tx) => tx.rows(
    `SELECT u.id, u.display_name, u.email, m.role, m.created_at FROM workspace_members m JOIN users u ON u.id = m.user_id WHERE m.workspace_id = $1
      ORDER BY array_position(ARRAY['owner','admin','developer','viewer'], m.role), u.display_name`, [workspaceId]))
  return rows.map((r) => ({ userId: r.id, name: r.display_name, email: r.email, role: r.role, joinedAt: r.created_at }))
}

/** Admins manage developers and viewers; only the owner can create or change admins. */
function assertCanTouchRole(ctx: WsCtx, target: Role, next?: Role) {
  if (target === 'owner' || next === 'owner') throw new DomainError('FORBIDDEN', 'Ownership moves only through Transfer ownership.')
  if (ctx.role !== 'owner' && (target === 'admin' || next === 'admin')) throw new DomainError('FORBIDDEN', 'Only the owner can manage admins.')
}

export async function changeMemberRole(ctx: WsCtx, userId: string, role: Role) {
  assertCan(ctx, 'members.manage')
  await run(async (tx) => {
    const m = await tx.one<{ role: Role }>(`SELECT role FROM workspace_members WHERE workspace_id = $1 AND user_id = $2 FOR UPDATE`, [ctx.workspace.id, userId])
    if (!m) throw new DomainError('NOT_FOUND', 'Member not found.')
    assertCanTouchRole(ctx, m.role, role)
    await tx.query(`UPDATE workspace_members SET role = $3 WHERE workspace_id = $1 AND user_id = $2`, [ctx.workspace.id, userId, role])
    await append(tx, { workspaceId: ctx.workspace.id, actorUserId: ctx.actor.userId, action: 'member.role_changed', targetType: 'user', targetId: userId, diff: { from: m.role, to: role }, ip: ctx.actor.ip })
  })
}

export async function removeMember(ctx: WsCtx, userId: string) {
  const self = userId === ctx.actor.userId
  if (!self) assertCan(ctx, 'members.manage')
  await run(async (tx) => {
    const m = await tx.one<{ role: Role }>(`SELECT role FROM workspace_members WHERE workspace_id = $1 AND user_id = $2 FOR UPDATE`, [ctx.workspace.id, userId])
    if (!m) throw new DomainError('NOT_FOUND', 'Member not found.')
    if (m.role === 'owner') throw new DomainError('LAST_OWNER', 'The owner cannot be removed. Transfer ownership first.')
    if (!self) assertCanTouchRole(ctx, m.role)
    await tx.query(`DELETE FROM workspace_members WHERE workspace_id = $1 AND user_id = $2`, [ctx.workspace.id, userId])
    await tx.query(`UPDATE users SET last_workspace_id = NULL WHERE id = $1 AND last_workspace_id = $2`, [userId, ctx.workspace.id])
    await append(tx, { workspaceId: ctx.workspace.id, actorUserId: ctx.actor.userId, action: self ? 'member.left' : 'member.removed', targetType: 'user', targetId: userId, ip: ctx.actor.ip })
  })
}

export async function transferOwnership(ctx: WsCtx, toUserId: string) {
  if (ctx.role !== 'owner') throw new DomainError('FORBIDDEN', 'Only the owner can transfer ownership.')
  await run(async (tx) => {
    const m = await tx.one(`SELECT 1 FROM workspace_members WHERE workspace_id = $1 AND user_id = $2 FOR UPDATE`, [ctx.workspace.id, toUserId])
    if (!m || toUserId === ctx.actor.userId) throw new DomainError('VALIDATION', 'Pick another member of this workspace.')
    await tx.query(`UPDATE workspace_members SET role = 'admin' WHERE workspace_id = $1 AND user_id = $2`, [ctx.workspace.id, ctx.actor.userId])
    await tx.query(`UPDATE workspace_members SET role = 'owner' WHERE workspace_id = $1 AND user_id = $2`, [ctx.workspace.id, toUserId])
    await tx.query(`UPDATE workspaces SET owner_id = $2 WHERE id = $1`, [ctx.workspace.id, toUserId])
    await append(tx, { workspaceId: ctx.workspace.id, actorUserId: ctx.actor.userId, action: 'workspace.ownership_transferred', targetType: 'user', targetId: toUserId, ip: ctx.actor.ip })
  })
}

// ------------------------------------------------------------------ invitations

const INVITE_DAYS = 7
export interface InvitationRow { id: string; email: string; role: Role; expiresAt: Date; createdAt: Date }

export async function listInvitations(workspaceId: string): Promise<InvitationRow[]> {
  const rows = await read((tx) => tx.rows(`SELECT * FROM invitations WHERE workspace_id = $1 AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now() ORDER BY created_at DESC`, [workspaceId]))
  return rows.map((r) => ({ id: r.id, email: r.email, role: r.role, expiresAt: r.expires_at, createdAt: r.created_at }))
}

export async function inviteMember(ctx: WsCtx, emailRaw: string, role: Exclude<Role, 'owner'>) {
  assertCan(ctx, 'members.manage')
  assertCanTouchRole(ctx, role)
  const email = emailRaw.trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new DomainError('VALIDATION', 'Enter a valid email address.', { field: 'email' })
  return run(async (tx) => {
    const already = await tx.one(`SELECT 1 FROM workspace_members m JOIN users u ON u.id = m.user_id WHERE m.workspace_id = $1 AND u.email = $2`, [ctx.workspace.id, email])
    if (already) throw new DomainError('CONFLICT', 'That person is already a member.', { field: 'email' })
    const raw = randomToken(32)
    const id = newId('inv')
    const expires = new Date(Date.now() + INVITE_DAYS * 86_400_000)
    try {
      await tx.query(`INSERT INTO invitations (id, workspace_id, email, role, token_hash, invited_by, expires_at) VALUES ($1,$2,$3,$4,$5,$6,$7)`, [id, ctx.workspace.id, email, role, hashToken(raw), ctx.actor.userId, expires])
    } catch (e) {
      if (isUniqueViolation(e)) throw new DomainError('CONFLICT', 'An invitation to that address is already pending.', { field: 'email' })
      throw e
    }
    await send(tx, inviteMail(email, ctx.workspace.name, ctx.actor.label, role, raw, expires))
    await append(tx, { workspaceId: ctx.workspace.id, actorUserId: ctx.actor.userId, action: 'invitation.created', targetType: 'invitation', targetId: id, diff: { email, role }, ip: ctx.actor.ip })
    return { id }
  })
}

export async function revokeInvitation(ctx: WsCtx, id: string) {
  assertCan(ctx, 'members.manage')
  await run(async (tx) => {
    const r = await tx.query(`UPDATE invitations SET revoked_at = now() WHERE id = $1 AND workspace_id = $2 AND accepted_at IS NULL AND revoked_at IS NULL`, [id, ctx.workspace.id])
    if (!r.rowCount) throw new DomainError('NOT_FOUND', 'Invitation not found.')
    await append(tx, { workspaceId: ctx.workspace.id, actorUserId: ctx.actor.userId, action: 'invitation.revoked', targetType: 'invitation', targetId: id, ip: ctx.actor.ip })
  })
}

export async function previewInvitation(raw: string) {
  const r = await read((tx) => tx.one(
    `SELECT i.email, i.role, i.expires_at, i.accepted_at, i.revoked_at, w.name AS workspace_name FROM invitations i JOIN workspaces w ON w.id = i.workspace_id WHERE i.token_hash = $1`, [hashToken(raw)]))
  if (!r) return null
  return { email: r.email as string, role: r.role as Role, workspaceName: r.workspace_name as string, state: r.accepted_at ? 'accepted' : r.revoked_at ? 'revoked' : new Date(r.expires_at) < new Date() ? 'expired' : 'pending' } as const
}

/** The signed-in address must match the invited one. The conditional UPDATE makes a double accept impossible. */
export async function acceptInvitation(user: { id: string; email: string; displayName: string }, raw: string) {
  return run(async (tx) => {
    const r = await tx.one<any>(`UPDATE invitations SET accepted_at = now() WHERE token_hash = $1 AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now() AND email = $2 RETURNING workspace_id, role, invited_by`, [hashToken(raw), user.email])
    if (!r) {
      const exists = await tx.one<any>(`SELECT email FROM invitations WHERE token_hash = $1`, [hashToken(raw)])
      if (exists && exists.email.toLowerCase() !== user.email.toLowerCase()) throw new DomainError('FORBIDDEN', `This invitation was sent to ${exists.email}. Sign in with that address.`)
      throw new DomainError('TOKEN_INVALID', 'This invitation is no longer valid.')
    }
    await tx.query(`INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, [r.workspace_id, user.id, r.role])
    const ws = await tx.one<any>(`SELECT slug, name FROM workspaces WHERE id = $1`, [r.workspace_id])
    await append(tx, { workspaceId: r.workspace_id, actorUserId: user.id, action: 'invitation.accepted', targetType: 'user', targetId: user.id, diff: { role: r.role } })
    if (r.invited_by) await notify(tx, r.invited_by, { kind: 'member', title: `${user.displayName} joined ${ws.name}`, workspaceId: r.workspace_id, href: `/app/w/${ws.slug}/members` })
    return { slug: ws.slug as string }
  })
}

// ------------------------------------------------------------------ plan limits

export async function planOf(tx: Tx, workspaceId: string) {
  const r = await tx.one<any>(`SELECT p.id, p.name, p.limits FROM workspaces w JOIN plans p ON p.id = w.plan_id WHERE w.id = $1`, [workspaceId])
  return r as { id: string; name: string; limits: { max_routes: number; max_clients: number; monthly_requests: number; log_retention_days: number; rate_per_minute: number } }
}

/** Counts across both environments of the workspace. Free: 3 routes and 5 clients in total. */
export async function assertWithinPlan(tx: Tx, workspaceId: string, what: 'routes' | 'clients') {
  const plan = await planOf(tx, workspaceId)
  const limit = what === 'routes' ? plan.limits.max_routes : plan.limits.max_clients
  const table = what === 'routes' ? 'routes' : 'clients'
  const used = (await tx.one<{ n: number }>(`SELECT count(*)::int AS n FROM ${table} t JOIN environments e ON e.id = t.environment_id WHERE e.workspace_id = $1`, [workspaceId]))?.n ?? 0
  if (used >= limit) throw planLimit(what, limit, used)
}
