import { newId } from '@/lib/ids'
import { tx as run, read, isUniqueViolation } from '@/lib/db'
import { DomainError } from '@/lib/errors'
import { parsePattern, PatternError, routesConflict } from '@/core/pattern'
import { append } from '@/modules/audit'
import { assertCan } from '@/modules/workspaces/rbac'
import { assertWithinPlan, type EnvCtx } from '@/modules/workspaces'
import { parseOrThrow, routeInput, type RouteInput } from './schemas'
import { publishSnapshot } from './snapshot'

export interface RouteRow {
  id: string; name: string; host: string | null; pathPattern: string; methods: string[]; upstreamId: string; upstreamName: string; stripPrefix: string | null
  timeoutMs: number; requiredScopes: string[]; authMode: 'key' | 'token' | 'either' | 'none'; forwardAuth: boolean; maxBodyBytes: number; enabled: boolean
  version: number; etag: string; createdAt: Date
}

export const etagOf = (version: number) => `W/"${version}"`

const map = (r: any): RouteRow => ({
  id: r.id, name: r.name, host: r.host, pathPattern: r.path_pattern, methods: r.methods, upstreamId: r.upstream_id, upstreamName: r.upstream_name ?? '', stripPrefix: r.strip_prefix,
  timeoutMs: r.timeout_ms, requiredScopes: r.required_scopes, authMode: r.auth_mode, forwardAuth: r.forward_auth, maxBodyBytes: r.max_body_bytes, enabled: r.enabled,
  version: r.version, etag: etagOf(r.version), createdAt: r.created_at,
})

export async function listRoutes(envId: string): Promise<RouteRow[]> {
  const rows = await read((tx) => tx.rows(`SELECT r.*, u.name AS upstream_name FROM routes r JOIN upstreams u ON u.id = r.upstream_id WHERE r.environment_id = $1 ORDER BY r.path_pattern, r.name`, [envId]))
  return rows.map(map)
}

export async function getRoute(envId: string, id: string): Promise<RouteRow> {
  const r = await read((tx) => tx.one(`SELECT r.*, u.name AS upstream_name FROM routes r JOIN upstreams u ON u.id = r.upstream_id WHERE r.id = $1 AND r.environment_id = $2`, [id, envId]))
  if (!r) throw new DomainError('NOT_FOUND', 'Route not found.')
  return map(r)
}

function checkPattern(v: RouteInput) {
  try { parsePattern(v.path_pattern) } catch (e) { if (e instanceof PatternError) throw new DomainError('VALIDATION', e.message, { field: 'path_pattern' }); throw e }
  if (v.strip_prefix && v.strip_prefix !== '/') {
    const lit = '/' + parsePattern(v.path_pattern).filter((s) => s.kind === 'lit').map((s) => (s as any).value).join('/')
    const prefix = v.strip_prefix.replace(/\/$/, '')
    if (!v.path_pattern.startsWith(prefix)) throw new DomainError('VALIDATION', `Strip prefix must be the start of the path (for example ${lit.split('/').slice(0, 2).join('/') || '/v1'}).`, { field: 'strip_prefix' })
  }
}

async function assertNoConflict(tx: import('@/lib/db').Tx, envId: string, v: RouteInput, selfId?: string) {
  const others = await tx.rows<any>(`SELECT id, name, host, path_pattern, methods FROM routes WHERE environment_id = $1 ${selfId ? 'AND id <> $2' : ''}`, selfId ? [envId, selfId] : [envId])
  const clash = others.find((o) => routesConflict({ host: o.host, pathPattern: o.path_pattern, methods: o.methods }, { host: v.host ?? null, pathPattern: v.path_pattern, methods: v.methods }))
  if (clash) throw new DomainError('CONFLICT', `This route overlaps "${clash.name}" (${clash.path_pattern}) with the same specificity. Change the path or methods.`, { field: 'path_pattern', conflicts_with: clash.id })
}

export async function createRoute(ctx: EnvCtx, input: unknown) {
  assertCan(ctx, 'routes.write')
  const v = parseOrThrow(routeInput, input)
  checkPattern(v)
  const id = newId('rt')
  try {
    return await run(async (tx) => {
      const up = await tx.one(`SELECT 1 FROM upstreams WHERE id = $1 AND environment_id = $2`, [v.upstream_id, ctx.env.id])
      if (!up) throw new DomainError('VALIDATION', 'Pick an upstream from this environment.', { field: 'upstream_id' })
      await assertWithinPlan(tx, ctx.workspace.id, 'routes')
      await assertNoConflict(tx, ctx.env.id, v)
      await tx.query(
        `INSERT INTO routes (id, environment_id, upstream_id, name, host, path_pattern, methods, strip_prefix, timeout_ms, required_scopes, auth_mode, forward_auth, max_body_bytes, enabled)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
        [id, ctx.env.id, v.upstream_id, v.name, v.host ?? null, v.path_pattern, v.methods, v.strip_prefix ?? null, v.timeout_ms, v.required_scopes, v.auth_mode, v.forward_auth, v.max_body_bytes, v.enabled])
      const version = await publishSnapshot(tx, ctx.env.id, { reason: `route ${v.name} created`, userId: ctx.actor.userId })
      await append(tx, { workspaceId: ctx.workspace.id, actorUserId: ctx.actor.userId, actorLabel: ctx.actor.userId ? null : ctx.actor.label, action: 'route.created', targetType: 'route', targetId: id, diff: { after: v, environment: ctx.env.name }, ip: ctx.actor.ip })
      return { id, etag: etagOf(1), config_version: version }
    })
  } catch (e) {
    if (isUniqueViolation(e)) throw new DomainError('CONFLICT', 'A route with that name, or the same host, path and methods, already exists.', { field: 'name' })
    throw e
  }
}

/** Optimistic concurrency: `ifMatch` must be the etag the editor loaded, otherwise 412 and nothing changes. */
export async function updateRoute(ctx: EnvCtx, id: string, input: unknown, ifMatch?: string | null) {
  assertCan(ctx, 'routes.write')
  const v = parseOrThrow(routeInput, input)
  checkPattern(v)
  try {
    return await run(async (tx) => {
      const before = await tx.one<any>(`SELECT * FROM routes WHERE id = $1 AND environment_id = $2 FOR UPDATE`, [id, ctx.env.id])
      if (!before) throw new DomainError('NOT_FOUND', 'Route not found.')
      if (ifMatch && ifMatch !== etagOf(before.version)) throw new DomainError('STALE_ETAG', 'Someone else changed this route. Reload it and review the differences.', { current_etag: etagOf(before.version) })
      const up = await tx.one(`SELECT 1 FROM upstreams WHERE id = $1 AND environment_id = $2`, [v.upstream_id, ctx.env.id])
      if (!up) throw new DomainError('VALIDATION', 'Pick an upstream from this environment.', { field: 'upstream_id' })
      await assertNoConflict(tx, ctx.env.id, v, id)
      await tx.query(
        `UPDATE routes SET upstream_id=$3, name=$4, host=$5, path_pattern=$6, methods=$7, strip_prefix=$8, timeout_ms=$9, required_scopes=$10, auth_mode=$11, forward_auth=$12, max_body_bytes=$13, enabled=$14, version = version + 1
          WHERE id = $1 AND environment_id = $2`,
        [id, ctx.env.id, v.upstream_id, v.name, v.host ?? null, v.path_pattern, v.methods, v.strip_prefix ?? null, v.timeout_ms, v.required_scopes, v.auth_mode, v.forward_auth, v.max_body_bytes, v.enabled])
      const version = await publishSnapshot(tx, ctx.env.id, { reason: `route ${v.name} updated`, userId: ctx.actor.userId })
      await append(tx, { workspaceId: ctx.workspace.id, actorUserId: ctx.actor.userId, actorLabel: ctx.actor.userId ? null : ctx.actor.label, action: 'route.updated', targetType: 'route', targetId: id,
        diff: { before: { name: before.name, path_pattern: before.path_pattern, methods: before.methods, required_scopes: before.required_scopes, enabled: before.enabled, timeout_ms: before.timeout_ms }, after: { name: v.name, path_pattern: v.path_pattern, methods: v.methods, required_scopes: v.required_scopes, enabled: v.enabled, timeout_ms: v.timeout_ms } }, ip: ctx.actor.ip })
      return { etag: etagOf(before.version + 1), config_version: version }
    })
  } catch (e) {
    if (isUniqueViolation(e)) throw new DomainError('CONFLICT', 'A route with that name, or the same host, path and methods, already exists.', { field: 'name' })
    throw e
  }
}

export async function setRouteEnabled(ctx: EnvCtx, id: string, enabled: boolean) {
  assertCan(ctx, 'routes.write')
  return run(async (tx) => {
    const r = await tx.one<any>(`UPDATE routes SET enabled = $3, version = version + 1 WHERE id = $1 AND environment_id = $2 RETURNING name`, [id, ctx.env.id, enabled])
    if (!r) throw new DomainError('NOT_FOUND', 'Route not found.')
    const version = await publishSnapshot(tx, ctx.env.id, { reason: `route ${r.name} ${enabled ? 'enabled' : 'disabled'}`, userId: ctx.actor.userId })
    await append(tx, { workspaceId: ctx.workspace.id, actorUserId: ctx.actor.userId, actorLabel: ctx.actor.userId ? null : ctx.actor.label, action: enabled ? 'route.enabled' : 'route.disabled', targetType: 'route', targetId: id, ip: ctx.actor.ip })
    return { config_version: version }
  })
}

export async function deleteRoute(ctx: EnvCtx, id: string) {
  assertCan(ctx, 'routes.write')
  return run(async (tx) => {
    const r = await tx.one<any>(`DELETE FROM routes WHERE id = $1 AND environment_id = $2 RETURNING name, path_pattern`, [id, ctx.env.id])
    if (!r) throw new DomainError('NOT_FOUND', 'Route not found.')
    const version = await publishSnapshot(tx, ctx.env.id, { reason: `route ${r.name} deleted`, userId: ctx.actor.userId })
    await append(tx, { workspaceId: ctx.workspace.id, actorUserId: ctx.actor.userId, actorLabel: ctx.actor.userId ? null : ctx.actor.label, action: 'route.deleted', targetType: 'route', targetId: id, diff: { name: r.name, path_pattern: r.path_pattern }, ip: ctx.actor.ip })
    return { config_version: version }
  })
}
