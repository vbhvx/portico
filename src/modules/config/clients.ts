import { randomUUID } from 'node:crypto'
import { newId } from '@/lib/ids'
import { env as appEnv } from '@/lib/env'
import { tx as run, read, isUniqueViolation, type Tx } from '@/lib/db'
import { decrypt } from '@/lib/crypto'
import { DomainError } from '@/lib/errors'
import { enforceRateLimit } from '@/lib/rate-limit'
import { constantTimeEqual, generateKey, hashSecret, parseKey, signAccessToken } from '@/lib/keys'
import { append } from '@/modules/audit'
import { assertEmailVerified } from '@/modules/identity'
import { notifyAdmins } from '@/modules/notifications'
import { assertCan } from '@/modules/workspaces/rbac'
import { assertWithinPlan, type EnvCtx } from '@/modules/workspaces'
import { clientInput, parseOrThrow } from './schemas'
import { kidOf, publishSnapshot } from './snapshot'

export interface ClientRow {
  id: string; name: string; planTier: 'standard' | 'premium' | 'internal'; scopes: string[]; status: 'active' | 'suspended' | 'revoked'
  activeKeys: number; lastUsedAt: Date | null; createdAt: Date
}
export interface KeyRow {
  id: string; prefix: string; last4: string; label: string | null; createdAt: Date; expiresAt: Date | null; revokedAt: Date | null
  graceUntil: Date | null; lastUsedAt: Date | null; rotatedFrom: string | null
  state: 'active' | 'rotating' | 'revoked' | 'expired'
}

const mapClient = (r: any): ClientRow => ({
  id: r.id, name: r.name, planTier: r.plan_tier, scopes: r.scopes, status: r.status, activeKeys: r.active_keys ?? 0, lastUsedAt: r.last_used_at ?? null, createdAt: r.created_at,
})

const keyState = (r: any): KeyRow['state'] =>
  r.revoked_at || (r.grace_until && new Date(r.grace_until) <= new Date()) ? 'revoked' : r.expires_at && new Date(r.expires_at) <= new Date() ? 'expired' : r.grace_until ? 'rotating' : 'active'

const mapKey = (r: any): KeyRow => ({
  id: r.id, prefix: String(r.prefix), last4: r.last4, label: r.label, createdAt: r.created_at, expiresAt: r.expires_at, revokedAt: r.revoked_at,
  graceUntil: r.grace_until, lastUsedAt: r.last_used_at, rotatedFrom: r.rotated_from, state: keyState(r),
})

const actorFields = (ctx: EnvCtx) => ({ workspaceId: ctx.workspace.id, actorUserId: ctx.actor.userId, actorLabel: ctx.actor.userId ? null : ctx.actor.label, ip: ctx.actor.ip })

export async function listClients(envId: string): Promise<ClientRow[]> {
  const rows = await read((tx) => tx.rows(
    `SELECT c.*, (SELECT count(*)::int FROM api_keys k WHERE k.client_id = c.id AND k.revoked_at IS NULL AND (k.grace_until IS NULL OR k.grace_until > now())) AS active_keys,
            (SELECT max(k.last_used_at) FROM api_keys k WHERE k.client_id = c.id) AS last_used_at
       FROM clients c WHERE c.environment_id = $1 ORDER BY c.created_at DESC`, [envId]))
  return rows.map(mapClient)
}

export async function getClient(envId: string, id: string): Promise<ClientRow> {
  const r = await read((tx) => tx.one(`SELECT c.*, (SELECT count(*)::int FROM api_keys k WHERE k.client_id = c.id AND k.revoked_at IS NULL AND (k.grace_until IS NULL OR k.grace_until > now())) AS active_keys FROM clients c WHERE c.id = $1 AND c.environment_id = $2`, [id, envId]))
  if (!r) throw new DomainError('NOT_FOUND', 'Client not found.')
  return mapClient(r)
}

export async function listKeys(envId: string, clientId: string): Promise<KeyRow[]> {
  const rows = await read((tx) => tx.rows(`SELECT k.* FROM api_keys k JOIN clients c ON c.id = k.client_id WHERE k.client_id = $1 AND c.environment_id = $2 ORDER BY k.created_at DESC`, [clientId, envId]))
  return rows.map(mapKey)
}

async function assertActorVerified(ctx: EnvCtx, what: string) {
  if (ctx.actor.userId) await assertEmailVerified(ctx.actor.userId, what)
}

export async function createClient(ctx: EnvCtx, input: unknown) {
  assertCan(ctx, 'clients.write')
  await assertActorVerified(ctx, 'create clients')
  const v = parseOrThrow(clientInput, input)
  const id = newId('cl')
  try {
    return await run(async (tx) => {
      await assertWithinPlan(tx, ctx.workspace.id, 'clients')
      await tx.query(`INSERT INTO clients (id, environment_id, name, plan_tier, scopes, created_by) VALUES ($1,$2,$3,$4,$5,$6)`, [id, ctx.env.id, v.name, v.plan_tier, v.scopes, ctx.actor.userId])
      const version = await publishSnapshot(tx, ctx.env.id, { reason: `client ${v.name} created`, userId: ctx.actor.userId })
      await append(tx, { ...actorFields(ctx), action: 'client.created', targetType: 'client', targetId: id, diff: { name: v.name, plan_tier: v.plan_tier, scopes: v.scopes, environment: ctx.env.name } })
      return { id, config_version: version }
    })
  } catch (e) {
    if (isUniqueViolation(e)) throw new DomainError('CONFLICT', 'A client with that name already exists.', { field: 'name' })
    throw e
  }
}

export async function updateClient(ctx: EnvCtx, id: string, input: unknown) {
  assertCan(ctx, 'clients.write')
  const v = parseOrThrow(clientInput, input)
  try {
    return await run(async (tx) => {
      const before = await tx.one<any>(`SELECT * FROM clients WHERE id = $1 AND environment_id = $2 FOR UPDATE`, [id, ctx.env.id])
      if (!before) throw new DomainError('NOT_FOUND', 'Client not found.')
      await tx.query(`UPDATE clients SET name = $3, plan_tier = $4, scopes = $5 WHERE id = $1 AND environment_id = $2`, [id, ctx.env.id, v.name, v.plan_tier, v.scopes])
      const version = await publishSnapshot(tx, ctx.env.id, { reason: `client ${v.name} updated`, userId: ctx.actor.userId })
      await append(tx, { ...actorFields(ctx), action: 'client.updated', targetType: 'client', targetId: id, diff: { before: { name: before.name, plan_tier: before.plan_tier, scopes: before.scopes }, after: { name: v.name, plan_tier: v.plan_tier, scopes: v.scopes } } })
      return { config_version: version }
    })
  } catch (e) {
    if (isUniqueViolation(e)) throw new DomainError('CONFLICT', 'A client with that name already exists.', { field: 'name' })
    throw e
  }
}

/** Suspending rejects every key of the client after one propagation cycle. */
export async function setClientStatus(ctx: EnvCtx, id: string, status: 'active' | 'suspended' | 'revoked') {
  assertCan(ctx, 'clients.write')
  return run(async (tx) => {
    const c = await tx.one<any>(`SELECT * FROM clients WHERE id = $1 AND environment_id = $2 FOR UPDATE`, [id, ctx.env.id])
    if (!c) throw new DomainError('NOT_FOUND', 'Client not found.')
    if (c.status === 'revoked') throw new DomainError('CONFLICT', 'A revoked client cannot be changed. Create a new client.')
    await tx.query(`UPDATE clients SET status = $2 WHERE id = $1`, [id, status])
    if (status === 'revoked') await tx.query(`UPDATE api_keys SET revoked_at = now() WHERE client_id = $1 AND revoked_at IS NULL`, [id])
    const version = await publishSnapshot(tx, ctx.env.id, { reason: `client ${c.name} ${status}`, userId: ctx.actor.userId })
    await append(tx, { ...actorFields(ctx), action: `client.${status === 'active' ? 'reactivated' : status}`, targetType: 'client', targetId: id, diff: { from: c.status, to: status } })
    return { config_version: version }
  })
}

export interface IssuedKey { id: string; plaintext: string; prefix: string; last4: string; config_version: number }

async function insertKey(tx: Tx, clientId: string, createdBy: string | null, extra: { label?: string | null; expiresAt?: Date | null; rotatedFrom?: string | null } = {}) {
  const k = generateKey()
  const id = newId('key')
  await tx.query(`INSERT INTO api_keys (id, client_id, prefix, secret_hash, last4, label, created_by, expires_at, rotated_from) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [id, clientId, k.prefix, hashSecret(appEnv().KEY_PEPPER, k.secret), k.last4, extra.label ?? null, createdBy, extra.expiresAt ?? null, extra.rotatedFrom ?? null])
  return { id, plaintext: k.plaintext, prefix: k.prefix, last4: k.last4 }
}

/** The plaintext leaves this function once and is never stored or logged. */
export async function issueKey(ctx: EnvCtx, clientId: string, opts: { label?: string; expiresAt?: Date | null } = {}): Promise<IssuedKey> {
  assertCan(ctx, 'clients.write')
  await assertActorVerified(ctx, 'issue API keys')
  return run(async (tx) => {
    const c = await tx.one<any>(`SELECT * FROM clients WHERE id = $1 AND environment_id = $2 FOR UPDATE`, [clientId, ctx.env.id])
    if (!c) throw new DomainError('NOT_FOUND', 'Client not found.')
    if (c.status === 'revoked') throw new DomainError('CONFLICT', 'This client is revoked.')
    const active = (await tx.one<{ n: number }>(`SELECT count(*)::int AS n FROM api_keys WHERE client_id = $1 AND revoked_at IS NULL AND (grace_until IS NULL OR grace_until > now())`, [clientId]))?.n ?? 0
    if (active >= 5) throw new DomainError('CONFLICT', 'A client can have 5 active keys. Revoke one first.')
    const label = opts.label?.trim().slice(0, 60) || null
    const k = await insertKey(tx, clientId, ctx.actor.userId, { label, expiresAt: opts.expiresAt })
    const version = await publishSnapshot(tx, ctx.env.id, { reason: `key issued for ${c.name}`, userId: ctx.actor.userId })
    await append(tx, { ...actorFields(ctx), action: 'key.created', targetType: 'key', targetId: k.id, diff: { client: c.name, prefix: k.prefix, last4: k.last4, label } })
    return { ...k, config_version: version }
  })
}

/** Creates the replacement, and lets the old key keep working for `graceMinutes`. A second rotation while one is pending is a 409. */
export async function rotateKey(ctx: EnvCtx, keyId: string, graceMinutes = 15): Promise<IssuedKey> {
  assertCan(ctx, 'clients.write')
  await assertActorVerified(ctx, 'rotate API keys')
  if (!Number.isInteger(graceMinutes) || graceMinutes < 0 || graceMinutes > 1440) throw new DomainError('VALIDATION', 'Overlap must be 0 to 1440 minutes.', { field: 'grace_minutes' })
  return run(async (tx) => {
    const old = await tx.one<any>(`SELECT k.*, c.name AS client_name, c.id AS cid FROM api_keys k JOIN clients c ON c.id = k.client_id WHERE k.id = $1 AND c.environment_id = $2`, [keyId, ctx.env.id])
    if (!old) throw new DomainError('NOT_FOUND', 'Key not found.')
    await tx.query(`SELECT 1 FROM clients WHERE id = $1 FOR UPDATE`, [old.cid]) // serialises concurrent rotations of the same client
    const fresh = (await tx.one<any>(`SELECT * FROM api_keys WHERE id = $1`, [keyId]))!
    if (fresh.revoked_at || (fresh.grace_until && new Date(fresh.grace_until) <= new Date())) throw new DomainError('CONFLICT', 'This key is already revoked.')
    if (fresh.grace_until) throw new DomainError('CONFLICT', 'This key is already being rotated.')
    const k = await insertKey(tx, old.cid, ctx.actor.userId, { label: old.label, expiresAt: old.expires_at, rotatedFrom: keyId })
    await tx.query(`UPDATE api_keys SET grace_until = now() + ($2 || ' minutes')::interval WHERE id = $1`, [keyId, String(graceMinutes)])
    const version = await publishSnapshot(tx, ctx.env.id, { reason: `key rotated for ${old.client_name}`, userId: ctx.actor.userId })
    await append(tx, { ...actorFields(ctx), action: 'key.rotated', targetType: 'key', targetId: keyId, diff: { client: old.client_name, new_key: k.id, grace_minutes: graceMinutes } })
    return { ...k, config_version: version }
  })
}

/** Immediate. Gateways drop the key at the next snapshot, which is within 5 seconds. */
export async function revokeKey(ctx: EnvCtx, keyId: string) {
  assertCan(ctx, 'clients.write')
  return run(async (tx) => {
    const k = await tx.one<any>(`UPDATE api_keys k SET revoked_at = now() FROM clients c WHERE k.id = $1 AND c.id = k.client_id AND c.environment_id = $2 AND k.revoked_at IS NULL RETURNING k.prefix, k.last4, c.name AS client_name`, [keyId, ctx.env.id])
    if (!k) throw new DomainError('NOT_FOUND', 'Key not found or already revoked.')
    const version = await publishSnapshot(tx, ctx.env.id, { reason: `key revoked for ${k.client_name}`, userId: ctx.actor.userId })
    await append(tx, { ...actorFields(ctx), action: 'key.revoked', targetType: 'key', targetId: keyId, diff: { client: k.client_name, prefix: k.prefix } })
    await notifyAdmins(tx, ctx.workspace.id, { kind: 'key', title: `Key ...${k.last4} revoked`, body: `${k.client_name} in ${ctx.env.name}`, href: `/app/w/${ctx.workspace.slug}/e/${ctx.env.name}/clients` })
    return { config_version: version }
  })
}

/** Panic button: revokes every key in the environment. The caller must have passed the step-up check. */
export async function revokeAllKeys(ctx: EnvCtx) {
  if (ctx.role !== 'owner' && ctx.role !== 'admin') throw new DomainError('FORBIDDEN', 'Only owners and admins can revoke all keys.')
  return run(async (tx) => {
    const r = await tx.query(`UPDATE api_keys k SET revoked_at = now() FROM clients c WHERE c.id = k.client_id AND c.environment_id = $1 AND k.revoked_at IS NULL`, [ctx.env.id])
    const version = await publishSnapshot(tx, ctx.env.id, { reason: 'all keys revoked', userId: ctx.actor.userId })
    await append(tx, { ...actorFields(ctx), action: 'key.revoked_all', targetType: 'environment', targetId: ctx.env.id, diff: { count: r.rowCount } })
    await notifyAdmins(tx, ctx.workspace.id, { kind: 'key', title: `All keys revoked in ${ctx.env.name}`, body: `${r.rowCount} key(s)` })
    return { revoked: r.rowCount ?? 0, config_version: version }
  })
}

// ------------------------------------------------------------------ client-credentials exchange

export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60

/**
 * RFC 6749 client-credentials style exchange: a key is presented, a 15-minute EdDSA access token is returned.
 * Failures all look the same to the caller. The scope can be narrowed to a subset of the client's scopes.
 */
export async function exchangeKeyForToken(rawKey: string, requestedScope?: string, ip?: string) {
  const fail = () => new DomainError('UNAUTHENTICATED', 'invalid_client')
  if (ip) enforceRateLimit('token-ip', ip, 60, 60)
  const parsed = parseKey(rawKey)
  if (!parsed) throw fail()
  enforceRateLimit('token-key', parsed.prefix, 30, 60)
  const row = await read((tx) => tx.one<any>(
    `SELECT k.*, c.id AS cid, c.status AS cstatus, c.scopes AS cscopes, c.environment_id AS eid, e.signing_key_enc, e.public_key, w.status AS wstatus
       FROM api_keys k JOIN clients c ON c.id = k.client_id JOIN environments e ON e.id = c.environment_id JOIN workspaces w ON w.id = e.workspace_id WHERE k.prefix = $1`, [parsed.prefix]))
  const ok = row && constantTimeEqual(hashSecret(appEnv().KEY_PEPPER, parsed.secret), row.secret_hash)
  if (!row || !ok) throw fail()
  if (row.revoked_at || (row.grace_until && new Date(row.grace_until) <= new Date()) || (row.expires_at && new Date(row.expires_at) <= new Date()) || row.cstatus !== 'active' || row.wstatus !== 'active') throw fail()
  const have: string[] = row.cscopes
  const wanted = requestedScope?.split(/\s+/).filter(Boolean) ?? have
  const { scopeGranted } = await import('@/core/scopes')
  const granted = wanted.filter((s) => have.includes(s) || scopeGranted(s, have))
  if (requestedScope && granted.length !== wanted.length) throw new DomainError('VALIDATION', 'invalid_scope', { field: 'scope' })
  const now = Math.floor(Date.now() / 1000)
  const token = signAccessToken(decrypt(row.signing_key_enc), kidOf(row.public_key), {
    iss: 'portico', sub: row.cid, aud: row.eid, scope: granted.join(' '), jti: randomUUID(), key: row.id, iat: now, exp: now + ACCESS_TOKEN_TTL_SECONDS,
  })
  await run((tx) => tx.query(`UPDATE api_keys SET last_used_at = now() WHERE id = $1 AND (last_used_at IS NULL OR last_used_at < now() - interval '1 minute')`, [row.id]))
  return { access_token: token, token_type: 'Bearer' as const, expires_in: ACCESS_TOKEN_TTL_SECONDS, scope: granted.join(' ') }
}
