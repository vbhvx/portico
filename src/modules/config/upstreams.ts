import { newId } from '@/lib/ids'
import { env as appEnv } from '@/lib/env'
import { tx as run, read, isUniqueViolation } from '@/lib/db'
import { DomainError } from '@/lib/errors'
import { assertSafeUpstreamUrl } from '@/gateway/ssrf'
import { append } from '@/modules/audit'
import { assertCan } from '@/modules/workspaces/rbac'
import type { EnvCtx } from '@/modules/workspaces'
import { parseOrThrow, upstreamInput } from './schemas'
import { publishSnapshot } from './snapshot'

export interface UpstreamRow { id: string; name: string; baseUrl: string; connectTimeoutMs: number; tlsVerify: boolean; healthPath: string | null; healthState: 'unknown' | 'healthy' | 'degraded' | 'down'; healthCheckedAt: Date | null; routeCount: number; createdAt: Date }

const map = (r: any): UpstreamRow => ({
  id: r.id, name: r.name, baseUrl: r.base_url, connectTimeoutMs: r.connect_timeout_ms, tlsVerify: r.tls_verify, healthPath: r.health_path,
  healthState: r.health_state, healthCheckedAt: r.health_checked_at, routeCount: r.route_count ?? 0, createdAt: r.created_at,
})

export async function listUpstreams(envId: string): Promise<UpstreamRow[]> {
  const rows = await read((tx) => tx.rows(`SELECT u.*, (SELECT count(*)::int FROM routes r WHERE r.upstream_id = u.id) AS route_count FROM upstreams u WHERE u.environment_id = $1 ORDER BY u.name`, [envId]))
  return rows.map(map)
}

export async function getUpstream(envId: string, id: string): Promise<UpstreamRow> {
  const r = await read((tx) => tx.one(`SELECT u.*, (SELECT count(*)::int FROM routes r WHERE r.upstream_id = u.id) AS route_count FROM upstreams u WHERE u.id = $1 AND u.environment_id = $2`, [id, envId]))
  if (!r) throw new DomainError('NOT_FOUND', 'Upstream not found.')
  return map(r)
}

async function validateUrl(raw: string) {
  try {
    const u = await assertSafeUpstreamUrl(raw, appEnv().ALLOW_PRIVATE_UPSTREAMS)
    return u.toString().replace(/\/$/, '') || raw
  } catch (e) {
    throw new DomainError('VALIDATION', (e as Error).message, { field: 'base_url' })
  }
}

export async function createUpstream(ctx: EnvCtx, input: unknown) {
  assertCan(ctx, 'routes.write')
  const v = parseOrThrow(upstreamInput, input)
  const baseUrl = await validateUrl(v.base_url)
  const id = newId('up')
  try {
    return await run(async (tx) => {
      await tx.query(`INSERT INTO upstreams (id, environment_id, name, base_url, connect_timeout_ms, tls_verify, health_path) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [id, ctx.env.id, v.name, baseUrl, v.connect_timeout_ms ?? 3000, v.tls_verify ?? true, v.health_path ?? null])
      const version = await publishSnapshot(tx, ctx.env.id, { reason: `upstream ${v.name} created`, userId: ctx.actor.userId })
      await append(tx, { workspaceId: ctx.workspace.id, actorUserId: ctx.actor.userId, actorLabel: ctx.actor.userId ? null : ctx.actor.label, action: 'upstream.created', targetType: 'upstream', targetId: id, diff: { name: v.name, base_url: baseUrl, environment: ctx.env.name }, ip: ctx.actor.ip })
      return { id, config_version: version }
    })
  } catch (e) {
    if (isUniqueViolation(e)) throw new DomainError('CONFLICT', 'An upstream with that name already exists.', { field: 'name' })
    throw e
  }
}

export async function updateUpstream(ctx: EnvCtx, id: string, input: unknown) {
  assertCan(ctx, 'routes.write')
  const v = parseOrThrow(upstreamInput, input)
  const baseUrl = await validateUrl(v.base_url)
  try {
    return await run(async (tx) => {
      const before = await tx.one<any>(`SELECT * FROM upstreams WHERE id = $1 AND environment_id = $2 FOR UPDATE`, [id, ctx.env.id])
      if (!before) throw new DomainError('NOT_FOUND', 'Upstream not found.')
      await tx.query(`UPDATE upstreams SET name = $3, base_url = $4, connect_timeout_ms = $5, tls_verify = $6, health_path = $7, health_state = 'unknown' WHERE id = $1 AND environment_id = $2`,
        [id, ctx.env.id, v.name, baseUrl, v.connect_timeout_ms ?? before.connect_timeout_ms, v.tls_verify ?? before.tls_verify, v.health_path === undefined ? before.health_path : v.health_path])
      const version = await publishSnapshot(tx, ctx.env.id, { reason: `upstream ${v.name} updated`, userId: ctx.actor.userId })
      await append(tx, { workspaceId: ctx.workspace.id, actorUserId: ctx.actor.userId, actorLabel: ctx.actor.userId ? null : ctx.actor.label, action: 'upstream.updated', targetType: 'upstream', targetId: id, diff: { before: { name: before.name, base_url: before.base_url }, after: { name: v.name, base_url: baseUrl } }, ip: ctx.actor.ip })
      return { config_version: version }
    })
  } catch (e) {
    if (isUniqueViolation(e)) throw new DomainError('CONFLICT', 'An upstream with that name already exists.', { field: 'name' })
    throw e
  }
}

export async function deleteUpstream(ctx: EnvCtx, id: string) {
  assertCan(ctx, 'routes.write')
  return run(async (tx) => {
    const u = await tx.one<any>(`SELECT * FROM upstreams WHERE id = $1 AND environment_id = $2 FOR UPDATE`, [id, ctx.env.id])
    if (!u) throw new DomainError('NOT_FOUND', 'Upstream not found.')
    const used = (await tx.one<{ n: number }>(`SELECT count(*)::int AS n FROM routes WHERE upstream_id = $1`, [id]))?.n ?? 0
    if (used) throw new DomainError('UPSTREAM_IN_USE', `${used} route${used === 1 ? '' : 's'} still use this upstream. Move or delete them first.`)
    await tx.query(`DELETE FROM upstreams WHERE id = $1`, [id])
    const version = await publishSnapshot(tx, ctx.env.id, { reason: `upstream ${u.name} deleted`, userId: ctx.actor.userId })
    await append(tx, { workspaceId: ctx.workspace.id, actorUserId: ctx.actor.userId, actorLabel: ctx.actor.userId ? null : ctx.actor.label, action: 'upstream.deleted', targetType: 'upstream', targetId: id, diff: { name: u.name }, ip: ctx.actor.ip })
    return { config_version: version }
  })
}

/** One-shot probe from the control plane. 2xx/3xx healthy, 4xx degraded (reachable, unexpected), anything else down. */
export async function checkUpstreamHealth(envId: string, id: string): Promise<UpstreamRow['healthState']> {
  const u = await read((tx) => tx.one<any>(`SELECT * FROM upstreams WHERE id = $1 AND environment_id = $2`, [id, envId]))
  if (!u) throw new DomainError('NOT_FOUND', 'Upstream not found.')
  const { UpstreamPool, upstreamUrl } = await import('@/gateway/proxy')
  const pool = new UpstreamPool(appEnv().ALLOW_PRIVATE_UPSTREAMS)
  let state: UpstreamRow['healthState'] = 'down'
  try {
    const res = await pool.request({ id: u.id, name: u.name, baseUrl: u.base_url, connectTimeoutMs: u.connect_timeout_ms, tlsVerify: u.tls_verify }, upstreamUrl(u.base_url, u.health_path ?? '/', '', null), { method: 'GET', headers: new Headers({ 'user-agent': 'portico-health/1' }), body: null, timeoutMs: 3000 })
    await res.body?.cancel().catch(() => {})
    state = res.status < 400 ? 'healthy' : res.status < 500 ? 'degraded' : 'down'
  } catch { state = 'down' } finally { await pool.close() }
  await run((tx) => tx.query(`UPDATE upstreams SET health_state = $2, health_checked_at = now() WHERE id = $1`, [id, state]))
  return state
}
