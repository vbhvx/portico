import { createHash } from 'node:crypto'
import type { Tx } from '@/lib/db'
import { canonicalJson } from '@/core/canonical'
import type { Snapshot } from '@/core/types'

const kidOf = (publicPem: string) => createHash('sha256').update(publicPem).digest('hex').slice(0, 12)
export { kidOf }

/** Compiles the normalized config tables into the immutable structure a gateway serves from. */
export async function buildSnapshot(tx: Tx, environmentId: string, version: number, now = new Date()): Promise<Snapshot> {
  const env = await tx.one<any>(
    `SELECT e.*, w.slug AS ws_slug, w.status AS ws_status, p.limits FROM environments e JOIN workspaces w ON w.id = e.workspace_id JOIN plans p ON p.id = w.plan_id WHERE e.id = $1`, [environmentId])
  if (!env) throw new Error('environment not found')
  const serving = env.ws_status === 'active'
  const q = (sql: string) => (serving ? tx.rows(sql, [environmentId]) : Promise.resolve([] as any[]))
  const ups = await q(`SELECT * FROM upstreams WHERE environment_id = $1`)
  const routes = await q(`SELECT * FROM routes WHERE environment_id = $1`)
  const clients = await q(`SELECT * FROM clients WHERE environment_id = $1`)
  const keys = await q(`SELECT k.* FROM api_keys k JOIN clients c ON c.id = k.client_id WHERE c.environment_id = $1 AND (k.revoked_at IS NULL OR k.revoked_at > now() - interval '90 days')`)
  const rate = await q(`SELECT * FROM rate_limit_policies WHERE environment_id = $1`)
  const quota = await q(`SELECT * FROM quota_policies WHERE environment_id = $1`)

  const snap: Snapshot = {
    schema: 1,
    environment: {
      id: env.id, workspaceId: env.workspace_id, workspaceSlug: env.ws_slug, name: env.name, version,
      planMonthlyRequests: env.limits.monthly_requests, planRatePerMinute: env.limits.rate_per_minute, onLimiterFailure: env.on_limiter_failure,
    },
    upstreams: Object.fromEntries(ups.map((u) => [u.id, { id: u.id, name: u.name, baseUrl: u.base_url, connectTimeoutMs: u.connect_timeout_ms, tlsVerify: u.tls_verify }])),
    routes: routes.map((r) => ({
      id: r.id, name: r.name, host: r.host, pathPattern: r.path_pattern, methods: r.methods, upstreamId: r.upstream_id, stripPrefix: r.strip_prefix,
      timeoutMs: r.timeout_ms, requiredScopes: r.required_scopes, authMode: r.auth_mode, forwardAuth: r.forward_auth, maxBodyBytes: r.max_body_bytes, enabled: r.enabled,
    })),
    clients: Object.fromEntries(clients.map((c) => [c.id, { id: c.id, name: c.name, status: c.status, scopes: c.scopes, planTier: c.plan_tier }])),
    keys: {},
    revoked: {},
    rate: rate.map((p) => ({ scope: p.scope, clientId: p.client_id, routeId: p.route_id, limit: p.limit_count, windowSeconds: p.window_seconds, burst: p.burst })),
    quota: quota.map((q) => ({ clientId: q.client_id, routeId: q.route_id, period: q.period, max: Number(q.max_requests) })),
    jwt: { kid: kidOf(env.public_key), publicKeyPem: env.public_key },
    createdAt: now.toISOString(),
  }
  for (const k of keys) {
    const prefix = String(k.prefix)
    const graceOver = k.grace_until && new Date(k.grace_until) <= now
    if (k.revoked_at || graceOver) snap.revoked[prefix] = new Date(k.revoked_at ?? k.grace_until).toISOString()
    else snap.keys[prefix] = { id: k.id, clientId: k.client_id, hash: k.secret_hash, expiresAt: k.expires_at ? new Date(k.expires_at).toISOString() : null, graceUntil: k.grace_until ? new Date(k.grace_until).toISOString() : null, last4: k.last4 }
  }
  return snap
}

/**
 * Serialises version bumps with a row lock on the environment, builds from committed-plus-own-writes state, stores the snapshot.
 * Called inside the same transaction as the configuration change, so the change and its new version commit together.
 */
export async function publishSnapshot(tx: Tx, environmentId: string, opts: { reason: string; userId?: string | null }): Promise<number> {
  const row = await tx.one<{ config_version: number }>(`UPDATE environments SET config_version = config_version + 1 WHERE id = $1 RETURNING config_version`, [environmentId])
  if (!row) throw new Error('environment not found')
  const version = Number(row.config_version)
  const snap = await buildSnapshot(tx, environmentId, version)
  const checksum = createHash('sha256').update(canonicalJson(snap)).digest('hex')
  await tx.query(`INSERT INTO config_versions (environment_id, version, snapshot, checksum, reason, created_by) VALUES ($1,$2,$3,$4,$5,$6)`, [environmentId, version, JSON.stringify(snap), checksum, opts.reason, opts.userId ?? null])
  await tx.query(`DELETE FROM config_versions WHERE environment_id = $1 AND version < $2`, [environmentId, version - 49])
  return version
}

/** Final version for an environment that is being removed: gateways unload it, everything answers route_not_found. */
export async function publishTombstone(tx: Tx, environmentId: string): Promise<void> {
  const row = await tx.one<{ config_version: number }>(`SELECT config_version FROM environments WHERE id = $1 FOR UPDATE`, [environmentId])
  if (!row) return
  const version = Number(row.config_version) + 1
  const snap = await buildSnapshot(tx, environmentId, version)
  const empty: Snapshot = { ...snap, upstreams: {}, routes: [], clients: {}, keys: {}, revoked: {}, rate: [], quota: [] }
  await tx.query(`DELETE FROM config_versions WHERE environment_id = $1`, [environmentId])
  await tx.query(`INSERT INTO config_versions (environment_id, version, snapshot, checksum, reason) VALUES ($1,$2,$3,$4,'environment removed')`, [environmentId, version, JSON.stringify(empty), createHash('sha256').update(canonicalJson(empty)).digest('hex')])
}

