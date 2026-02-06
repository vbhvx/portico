import { newId } from '@/lib/ids'
import { tx as run, read, type Tx } from '@/lib/db'
import { DomainError } from '@/lib/errors'
import { effectiveRule, type Rule } from '@/core/limits'
import { append } from '@/modules/audit'
import { assertCan } from '@/modules/workspaces/rbac'
import type { EnvCtx } from '@/modules/workspaces'
import { rulesFor } from '@/gateway/rules'
import { parseOrThrow, quotaInput, ratePolicyInput } from './schemas'
import { buildSnapshot, publishSnapshot } from './snapshot'

export interface RatePolicyRow { id: string; scope: 'default' | 'client' | 'route' | 'client_route'; clientId: string | null; clientName: string | null; routeId: string | null; routeName: string | null; limit: number; windowSeconds: number; burst: number | null }
export interface QuotaRow { id: string; clientId: string | null; clientName: string | null; routeId: string | null; routeName: string | null; period: 'day' | 'month'; max: number }

export async function listRatePolicies(envId: string): Promise<RatePolicyRow[]> {
  const rows = await read((tx) => tx.rows(
    `SELECT p.*, c.name AS client_name, r.name AS route_name FROM rate_limit_policies p LEFT JOIN clients c ON c.id = p.client_id LEFT JOIN routes r ON r.id = p.route_id WHERE p.environment_id = $1 ORDER BY p.scope, p.created_at`, [envId]))
  return rows.map((p) => ({ id: p.id, scope: p.scope, clientId: p.client_id, clientName: p.client_name, routeId: p.route_id, routeName: p.route_name, limit: p.limit_count, windowSeconds: p.window_seconds, burst: p.burst }))
}

export async function listQuotas(envId: string): Promise<QuotaRow[]> {
  const rows = await read((tx) => tx.rows(
    `SELECT q.*, c.name AS client_name, r.name AS route_name FROM quota_policies q LEFT JOIN clients c ON c.id = q.client_id LEFT JOIN routes r ON r.id = q.route_id WHERE q.environment_id = $1 ORDER BY q.period, q.created_at`, [envId]))
  return rows.map((q) => ({ id: q.id, clientId: q.client_id, clientName: q.client_name, routeId: q.route_id, routeName: q.route_name, period: q.period, max: Number(q.max_requests) }))
}

async function assertTargets(tx: Tx, envId: string, clientId?: string | null, routeId?: string | null) {
  if (clientId && !(await tx.one(`SELECT 1 FROM clients WHERE id = $1 AND environment_id = $2`, [clientId, envId]))) throw new DomainError('VALIDATION', 'Pick a client from this environment.', { field: 'client_id' })
  if (routeId && !(await tx.one(`SELECT 1 FROM routes WHERE id = $1 AND environment_id = $2`, [routeId, envId]))) throw new DomainError('VALIDATION', 'Pick a route from this environment.', { field: 'route_id' })
}

const actor = (ctx: EnvCtx) => ({ workspaceId: ctx.workspace.id, actorUserId: ctx.actor.userId, actorLabel: ctx.actor.userId ? null : ctx.actor.label, ip: ctx.actor.ip })

/** Adds or replaces the policy for the same target (one policy per scope target). */
export async function setRatePolicy(ctx: EnvCtx, input: unknown) {
  assertCan(ctx, 'limits.write')
  const v = parseOrThrow(ratePolicyInput, input)
  const clientId = v.scope === 'client' || v.scope === 'client_route' ? v.client_id ?? null : null
  const routeId = v.scope === 'route' || v.scope === 'client_route' ? v.route_id ?? null : null
  if ((v.scope === 'client' || v.scope === 'client_route') && !clientId) throw new DomainError('VALIDATION', 'Pick a client.', { field: 'client_id' })
  if ((v.scope === 'route' || v.scope === 'client_route') && !routeId) throw new DomainError('VALIDATION', 'Pick a route.', { field: 'route_id' })
  if (v.burst != null && v.burst < v.limit) throw new DomainError('VALIDATION', 'Burst cannot be lower than the limit.', { field: 'burst' })
  return run(async (tx) => {
    await assertTargets(tx, ctx.env.id, clientId, routeId)
    const existing = await tx.one<any>(`SELECT * FROM rate_limit_policies WHERE environment_id = $1 AND scope = $2 AND coalesce(client_id,'') = $3 AND coalesce(route_id,'') = $4 FOR UPDATE`, [ctx.env.id, v.scope, clientId ?? '', routeId ?? ''])
    let id = existing?.id as string | undefined
    if (existing) await tx.query(`UPDATE rate_limit_policies SET limit_count = $2, window_seconds = $3, burst = $4 WHERE id = $1`, [existing.id, v.limit, v.window_seconds, v.burst ?? null])
    else { id = newId('pol'); await tx.query(`INSERT INTO rate_limit_policies (id, environment_id, scope, client_id, route_id, limit_count, window_seconds, burst) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [id, ctx.env.id, v.scope, clientId, routeId, v.limit, v.window_seconds, v.burst ?? null]) }
    const version = await publishSnapshot(tx, ctx.env.id, { reason: 'rate limit changed', userId: ctx.actor.userId })
    await append(tx, { ...actor(ctx), action: existing ? 'limit.updated' : 'limit.created', targetType: 'rate_limit', targetId: id, diff: { scope: v.scope, client_id: clientId, route_id: routeId, before: existing ? { limit: existing.limit_count, window_seconds: existing.window_seconds } : null, after: { limit: v.limit, window_seconds: v.window_seconds, burst: v.burst ?? null } } })
    return { id: id!, config_version: version }
  })
}

export async function deleteRatePolicy(ctx: EnvCtx, id: string) {
  assertCan(ctx, 'limits.write')
  return run(async (tx) => {
    const p = await tx.one<any>(`DELETE FROM rate_limit_policies WHERE id = $1 AND environment_id = $2 RETURNING *`, [id, ctx.env.id])
    if (!p) throw new DomainError('NOT_FOUND', 'Limit not found.')
    const version = await publishSnapshot(tx, ctx.env.id, { reason: 'rate limit removed', userId: ctx.actor.userId })
    await append(tx, { ...actor(ctx), action: 'limit.deleted', targetType: 'rate_limit', targetId: id, diff: { scope: p.scope, limit: p.limit_count, window_seconds: p.window_seconds } })
    return { config_version: version }
  })
}

export async function setQuota(ctx: EnvCtx, input: unknown) {
  assertCan(ctx, 'limits.write')
  const v = parseOrThrow(quotaInput, input)
  const clientId = v.client_id ?? null
  const routeId = v.route_id ?? null
  if (!clientId && !routeId) throw new DomainError('VALIDATION', 'Pick a client, a route, or both.', { field: 'client_id' })
  return run(async (tx) => {
    await assertTargets(tx, ctx.env.id, clientId, routeId)
    const existing = await tx.one<any>(`SELECT * FROM quota_policies WHERE environment_id = $1 AND coalesce(client_id,'') = $2 AND coalesce(route_id,'') = $3 AND period = $4 FOR UPDATE`, [ctx.env.id, clientId ?? '', routeId ?? '', v.period])
    let id = existing?.id as string | undefined
    if (existing) await tx.query(`UPDATE quota_policies SET max_requests = $2 WHERE id = $1`, [existing.id, v.max_requests])
    else { id = newId('pol'); await tx.query(`INSERT INTO quota_policies (id, environment_id, client_id, route_id, period, max_requests) VALUES ($1,$2,$3,$4,$5,$6)`, [id, ctx.env.id, clientId, routeId, v.period, v.max_requests]) }
    const version = await publishSnapshot(tx, ctx.env.id, { reason: 'quota changed', userId: ctx.actor.userId })
    await append(tx, { ...actor(ctx), action: existing ? 'quota.updated' : 'quota.created', targetType: 'quota', targetId: id, diff: { client_id: clientId, route_id: routeId, period: v.period, max: v.max_requests } })
    return { id: id!, config_version: version }
  })
}

export async function deleteQuota(ctx: EnvCtx, id: string) {
  assertCan(ctx, 'limits.write')
  return run(async (tx) => {
    const q = await tx.one<any>(`DELETE FROM quota_policies WHERE id = $1 AND environment_id = $2 RETURNING *`, [id, ctx.env.id])
    if (!q) throw new DomainError('NOT_FOUND', 'Quota not found.')
    const version = await publishSnapshot(tx, ctx.env.id, { reason: 'quota removed', userId: ctx.actor.userId })
    await append(tx, { ...actor(ctx), action: 'quota.deleted', targetType: 'quota', targetId: id, diff: { period: q.period, max: Number(q.max_requests) } })
    return { config_version: version }
  })
}

/** What the gateway will actually apply to this (client, route): every applicable rule and the lowest one. */
export async function explainEffectiveLimit(envId: string, clientId: string, routeId: string) {
  return read(async (tx) => {
    const snap = await buildSnapshot(tx, envId, 0)
    const client = snap.clients[clientId]
    const route = snap.routes.find((r) => r.id === routeId)
    if (!client || !route) throw new DomainError('NOT_FOUND', 'Client or route not found.')
    const { rules, quotas } = rulesFor(snap, client, route)
    const eff = effectiveRule<Rule>(rules)
    return { rules, quotas, effective: eff }
  })
}
