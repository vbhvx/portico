import { newId } from '@/lib/ids'
import { env as appEnv } from '@/lib/env'
import { tx as run, read } from '@/lib/db'
import { DomainError } from '@/lib/errors'
import { constantTimeEqual, generateManagementToken, hashSecret, parseManagementToken } from '@/lib/keys'
import { enforceRateLimit } from '@/lib/rate-limit'
import { append } from '@/modules/audit'
import { TOKEN_SCOPES, assertCan, type TokenScope } from '@/modules/workspaces/rbac'
import type { EnvCtx, WsCtx } from '@/modules/workspaces'

export interface TokenRow { id: string; name: string; prefix: string; last4: string; scopes: string[]; createdAt: Date; expiresAt: Date | null; lastUsedAt: Date | null; revokedAt: Date | null }

export async function listTokens(workspaceId: string): Promise<TokenRow[]> {
  const rows = await read((tx) => tx.rows(`SELECT * FROM management_tokens WHERE workspace_id = $1 ORDER BY created_at DESC`, [workspaceId]))
  return rows.map((r) => ({ id: r.id, name: r.name, prefix: String(r.prefix), last4: r.last4, scopes: r.scopes, createdAt: r.created_at, expiresAt: r.expires_at, lastUsedAt: r.last_used_at, revokedAt: r.revoked_at }))
}

export async function createToken(ctx: WsCtx, input: { name: string; scopes: string[]; expiresInDays?: number | null }) {
  assertCan(ctx, 'tokens.manage')
  const name = input.name.trim()
  if (!name || name.length > 60) throw new DomainError('VALIDATION', 'Name the token (up to 60 characters).', { field: 'name' })
  const scopes = [...new Set(input.scopes)].filter((s): s is TokenScope => (TOKEN_SCOPES as readonly string[]).includes(s))
  if (!scopes.length) throw new DomainError('VALIDATION', 'Pick at least one scope.', { field: 'scopes' })
  const t = generateManagementToken()
  const id = newId('pmt')
  const expires = input.expiresInDays ? new Date(Date.now() + input.expiresInDays * 86_400_000) : null
  await run(async (tx) => {
    await tx.query(`INSERT INTO management_tokens (id, workspace_id, name, prefix, token_hash, last4, scopes, created_by, expires_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [id, ctx.workspace.id, name, t.prefix, hashSecret(appEnv().KEY_PEPPER, t.secret), t.last4, scopes, ctx.actor.userId, expires])
    await append(tx, { workspaceId: ctx.workspace.id, actorUserId: ctx.actor.userId, action: 'token.created', targetType: 'management_token', targetId: id, diff: { name, scopes }, ip: ctx.actor.ip })
  })
  return { id, plaintext: t.plaintext }
}

export async function revokeToken(ctx: WsCtx, id: string) {
  assertCan(ctx, 'tokens.manage')
  await run(async (tx) => {
    const r = await tx.query(`UPDATE management_tokens SET revoked_at = now() WHERE id = $1 AND workspace_id = $2 AND revoked_at IS NULL`, [id, ctx.workspace.id])
    if (!r.rowCount) throw new DomainError('NOT_FOUND', 'Token not found.')
    await append(tx, { workspaceId: ctx.workspace.id, actorUserId: ctx.actor.userId, action: 'token.revoked', targetType: 'management_token', targetId: id, ip: ctx.actor.ip })
  })
}

/** Resolves `Authorization: Bearer pmt_...` to a workspace context limited to the token's scopes (60 requests a minute per token). */
export async function authenticateToken(raw: string, ip?: string): Promise<WsCtx> {
  const parsed = parseManagementToken(raw)
  const bad = new DomainError('UNAUTHENTICATED', 'Invalid management token.')
  if (!parsed) throw bad
  enforceRateLimit('mgmt-token', parsed.prefix, 60, 60)
  const r = await read((tx) => tx.one<any>(
    `SELECT t.*, w.slug, w.name AS ws_name, w.plan_id, w.status AS ws_status, w.owner_id, w.created_at AS ws_created FROM management_tokens t JOIN workspaces w ON w.id = t.workspace_id WHERE t.prefix = $1`, [parsed.prefix]))
  if (!r || !constantTimeEqual(hashSecret(appEnv().KEY_PEPPER, parsed.secret), r.token_hash)) throw bad
  if (r.revoked_at || (r.expires_at && new Date(r.expires_at) <= new Date()) || r.ws_status !== 'active') throw bad
  await run((tx) => tx.query(`UPDATE management_tokens SET last_used_at = now() WHERE id = $1 AND (last_used_at IS NULL OR last_used_at < now() - interval '1 minute')`, [r.id]))
  return {
    actor: { userId: null, label: `token:${parsed.prefix}`, ip }, role: 'admin', tokenScopes: r.scopes,
    workspace: { id: r.workspace_id, slug: r.slug, name: r.ws_name, planId: r.plan_id, status: r.ws_status, ownerId: r.owner_id, createdAt: r.ws_created },
  }
}

export type { EnvCtx }
