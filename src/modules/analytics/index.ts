import { z } from 'zod'
import { read, tx as run } from '@/lib/db'
import { DomainError } from '@/lib/errors'
import type { GatewayEvent } from '@/core/types'
import { likeEscape } from '@/lib/db'

// ------------------------------------------------------------------ ingest

const eventSchema = z.object({
  id: z.string().min(8).max(64),
  ts: z.string().datetime(),
  request_id: z.string().max(64),
  environment_id: z.string().max(64),
  route_id: z.string().max(64).nullable(),
  client_id: z.string().max(64).nullable(),
  key_id: z.string().max(64).nullable(),
  method: z.string().max(10),
  path_template: z.string().max(512),
  status: z.number().int().min(100).max(599),
  decision: z.enum(['allowed', 'blocked', 'error']),
  reason: z.string().max(64).nullable(),
  detail: z.record(z.string(), z.unknown()).nullable(),
  latency_ms: z.number().int().min(0).max(3_600_000),
  upstream_ms: z.number().int().min(0).max(3_600_000).nullable(),
  bytes_in: z.number().min(0),
  bytes_out: z.number().min(0),
  ip_hash: z.string().max(64).nullable(),
})

export const MAX_INGEST_BATCH = 5000

/** At-least-once ingest: events carry their own ULID, so a retried batch is a no-op (ON CONFLICT DO NOTHING). Unknown environments are rejected. */
export async function ingestEvents(raw: unknown[]): Promise<{ accepted: number; rejected: number }> {
  if (raw.length > MAX_INGEST_BATCH) throw new DomainError('VALIDATION', `At most ${MAX_INGEST_BATCH} events per batch.`)
  const valid: GatewayEvent[] = []
  let rejected = 0
  for (const r of raw) {
    const p = eventSchema.safeParse(r)
    if (p.success) valid.push(p.data as GatewayEvent); else rejected++
  }
  if (!valid.length) return { accepted: 0, rejected }
  return run(async (tx) => {
    const envIds = [...new Set(valid.map((e) => e.environment_id))]
    const known = new Set((await tx.rows<{ id: string }>(`SELECT id FROM environments WHERE id = ANY($1)`, [envIds])).map((r) => r.id))
    const rows = valid.filter((e) => known.has(e.environment_id))
    rejected += valid.length - rows.length
    let accepted = 0
    for (let i = 0; i < rows.length; i += 500) {
      const chunk = rows.slice(i, i + 500)
      const params: unknown[] = []
      const tuples = chunk.map((e, j) => {
        const o = j * 18
        params.push(e.id, e.ts, e.request_id, e.environment_id, e.route_id, e.client_id, e.key_id, e.method, e.path_template, e.status, e.decision, e.reason, e.detail ? JSON.stringify(e.detail) : null, e.latency_ms, e.upstream_ms, Math.round(e.bytes_in), Math.round(e.bytes_out), e.ip_hash)
        return `(${Array.from({ length: 18 }, (_, k) => `$${o + k + 1}`).join(',')})`
      })
      const r = await tx.query(
        `INSERT INTO request_events (id, ts, request_id, environment_id, route_id, client_id, key_id, method, path_template, status, decision, reason, detail, latency_ms, upstream_ms, bytes_in, bytes_out, ip_hash)
         VALUES ${tuples.join(',')} ON CONFLICT (id) DO NOTHING`, params)
      accepted += r.rowCount ?? 0
    }
    // last_used_at on keys, best effort and cheap: one UPDATE per distinct key in the batch.
    const keys = [...new Set(rows.filter((e) => e.key_id && e.decision !== 'blocked').map((e) => e.key_id!))]
    if (keys.length) await tx.query(`UPDATE api_keys SET last_used_at = now() WHERE id = ANY($1)`, [keys])
    return { accepted, rejected }
  })
}

// ------------------------------------------------------------------ logs

export interface LogFilters {
  from?: Date; to?: Date; clientId?: string; routeId?: string; status?: number; statusClass?: 2 | 3 | 4 | 5
  decision?: 'allowed' | 'blocked' | 'error'; reason?: string; q?: string; limit?: number; cursor?: string | null
}

export interface LogRow {
  id: string; ts: Date; requestId: string; routeId: string | null; routeName: string | null; clientId: string | null; clientName: string | null; keyId: string | null
  method: string; pathTemplate: string; status: number; decision: 'allowed' | 'blocked' | 'error'; reason: string | null; detail: any; latencyMs: number; upstreamMs: number | null; bytesIn: number; bytesOut: number
}

const MAX_RANGE_MS = 7 * 86_400_000
const mapLog = (r: any): LogRow => ({
  id: r.id, ts: r.ts, requestId: r.request_id, routeId: r.route_id, routeName: r.route_name, clientId: r.client_id, clientName: r.client_name, keyId: r.key_id,
  method: r.method, pathTemplate: r.path_template, status: r.status, decision: r.decision, reason: r.reason, detail: r.detail, latencyMs: r.latency_ms, upstreamMs: r.upstream_ms,
  bytesIn: Number(r.bytes_in), bytesOut: Number(r.bytes_out),
})

/** Raw logs always have a time bound (7 days max) and keyset pagination on (ts, id). */
export async function queryLogs(envId: string, f: LogFilters = {}): Promise<{ data: LogRow[]; nextCursor: string | null }> {
  const to = f.to ?? new Date()
  const from = f.from ?? new Date(to.getTime() - 3_600_000)
  if (to.getTime() - from.getTime() > MAX_RANGE_MS) throw new DomainError('RANGE_TOO_WIDE', 'Raw logs cover at most 7 days at a time. Narrow the range.')
  if (from > to) throw new DomainError('VALIDATION', 'The start must be before the end.')
  const limit = Math.min(Math.max(f.limit ?? 50, 1), 200)
  const p: unknown[] = [envId, from, to]
  let where = `e.environment_id = $1 AND e.ts >= $2 AND e.ts <= $3`
  const add = (sql: string, v: unknown) => { p.push(v); where += ` AND ${sql.replace('?', `$${p.length}`)}` }
  if (f.clientId) add('e.client_id = ?', f.clientId)
  if (f.routeId) add('e.route_id = ?', f.routeId)
  if (f.status) add('e.status = ?', f.status)
  if (f.statusClass) { add('e.status >= ?', f.statusClass * 100); add('e.status < ?', f.statusClass * 100 + 100) }
  if (f.decision) add('e.decision = ?', f.decision)
  if (f.reason) add('e.reason = ?', f.reason)
  if (f.q) add(`(e.request_id ILIKE ? ESCAPE '\\')`, `%${likeEscape(f.q)}%`)
  if (f.cursor) {
    try {
      const [ts, id] = JSON.parse(Buffer.from(f.cursor, 'base64url').toString()) as [string, string]
      p.push(ts, id)
      where += ` AND (e.ts, e.id) < ($${p.length - 1}::timestamptz, $${p.length})`
    } catch { throw new DomainError('VALIDATION', 'Bad cursor.') }
  }
  p.push(limit + 1)
  const rows = await read((tx) => tx.rows(
    `SELECT e.*, r.name AS route_name, c.name AS client_name FROM request_events e LEFT JOIN routes r ON r.id = e.route_id LEFT JOIN clients c ON c.id = e.client_id
      WHERE ${where} ORDER BY e.ts DESC, e.id DESC LIMIT $${p.length}`, p))
  const page = rows.slice(0, limit)
  const last = page[page.length - 1]
  return { data: page.map(mapLog), nextCursor: rows.length > limit && last ? Buffer.from(JSON.stringify([new Date(last.ts).toISOString(), last.id])).toString('base64url') : null }
}

export async function getLog(envId: string, id: string): Promise<LogRow> {
  const r = await read((tx) => tx.one(`SELECT e.*, r.name AS route_name, c.name AS client_name FROM request_events e LEFT JOIN routes r ON r.id = e.route_id LEFT JOIN clients c ON c.id = e.client_id WHERE e.environment_id = $1 AND (e.id = $2 OR e.request_id = $2)`, [envId, id]))
  if (!r) throw new DomainError('NOT_FOUND', 'Log record not found.')
  return mapLog(r)
}

/** Events after a sequence number, oldest first. The live tail polls this once a second. */
export async function tailLogs(envId: string, afterSeq: number, limit = 100): Promise<{ rows: (LogRow & { seq: number })[]; lastSeq: number }> {
  const rows = await read((tx) => tx.rows(
    `SELECT e.*, r.name AS route_name, c.name AS client_name FROM request_events e LEFT JOIN routes r ON r.id = e.route_id LEFT JOIN clients c ON c.id = e.client_id
      WHERE e.environment_id = $1 AND e.seq > $2 ORDER BY e.seq ASC LIMIT $3`, [envId, afterSeq, limit]))
  return { rows: rows.map((r) => ({ ...mapLog(r), seq: Number(r.seq) })), lastSeq: rows.length ? Number(rows[rows.length - 1].seq) : afterSeq }
}

export async function latestSeq(envId: string): Promise<number> {
  return Number((await read((tx) => tx.one<{ m: number | null }>(`SELECT max(seq) AS m FROM request_events WHERE environment_id = $1`, [envId])))?.m ?? 0)
}

// ------------------------------------------------------------------ traffic

export const RANGES = { '15m': 15, '1h': 60, '6h': 360, '24h': 1440, '7d': 10080 } as const
export type RangeKey = keyof typeof RANGES

export interface Summary {
  total: number; rps: number; errorRate: number; blocked: number; allowed: number; errors: number
  p50: number; p95: number; p99: number; bytesOut: number
  reasons: { reason: string; count: number }[]
}

export async function trafficSummary(envId: string, range: RangeKey = '1h'): Promise<Summary> {
  const minutes = RANGES[range]
  return read(async (tx) => {
    const s = await tx.one<any>(
      `SELECT count(*)::int AS total,
              count(*) FILTER (WHERE decision = 'allowed')::int AS allowed,
              count(*) FILTER (WHERE decision = 'blocked')::int AS blocked,
              count(*) FILTER (WHERE decision = 'error')::int AS errors,
              coalesce(percentile_cont(0.5) WITHIN GROUP (ORDER BY latency_ms), 0)::float AS p50,
              coalesce(percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms), 0)::float AS p95,
              coalesce(percentile_cont(0.99) WITHIN GROUP (ORDER BY latency_ms), 0)::float AS p99,
              coalesce(sum(bytes_out), 0)::float AS bytes_out
         FROM request_events WHERE environment_id = $1 AND ts > now() - ($2 || ' minutes')::interval`, [envId, String(minutes)])
    const reasons = await tx.rows(`SELECT reason, count(*)::int AS count FROM request_events WHERE environment_id = $1 AND decision <> 'allowed' AND reason IS NOT NULL AND ts > now() - ($2 || ' minutes')::interval GROUP BY reason ORDER BY count DESC`, [envId, String(minutes)])
    return {
      total: s.total, allowed: s.allowed, blocked: s.blocked, errors: s.errors, rps: s.total / (minutes * 60), errorRate: s.total ? s.errors / s.total : 0,
      p50: Math.round(s.p50), p95: Math.round(s.p95), p99: Math.round(s.p99), bytesOut: s.bytes_out, reasons: reasons.map((r) => ({ reason: r.reason, count: r.count })),
    }
  })
}

export interface SeriesPoint { t: Date; total: number; blocked: number; errors: number; p95: number }

export async function trafficSeries(envId: string, range: RangeKey = '1h', buckets = 30): Promise<SeriesPoint[]> {
  const minutes = RANGES[range]
  const stepSeconds = Math.max(10, Math.round((minutes * 60) / buckets))
  const rows = await read((tx) => tx.rows(
    `SELECT g.t, coalesce(x.total, 0)::int AS total, coalesce(x.blocked, 0)::int AS blocked, coalesce(x.errors, 0)::int AS errors, coalesce(x.p95, 0)::float AS p95
       FROM generate_series(to_timestamp(floor(extract(epoch FROM now()) / $3::float) * $3::float) - ($2 || ' minutes')::interval + make_interval(secs => $3::float), to_timestamp(floor(extract(epoch FROM now()) / $3::float) * $3::float), make_interval(secs => $3::float)) AS g(t)
       LEFT JOIN (
         SELECT to_timestamp(floor(extract(epoch FROM ts) / $3::float) * $3::float) AS b, count(*) AS total, count(*) FILTER (WHERE decision = 'blocked') AS blocked, count(*) FILTER (WHERE decision = 'error') AS errors,
                percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms) AS p95
           FROM request_events WHERE environment_id = $1 AND ts > now() - ($2 || ' minutes')::interval - make_interval(secs => $3::float) GROUP BY 1
       ) x ON x.b = g.t ORDER BY g.t`, [envId, String(minutes), stepSeconds]))
  return rows.map((r) => ({ t: r.t, total: r.total, blocked: r.blocked, errors: r.errors, p95: r.p95 }))
}

export interface BreakdownRow { id: string | null; name: string; total: number; blocked: number; errors: number; p95: number; errorRate: number }

async function breakdown(envId: string, range: RangeKey, by: 'route' | 'client', limit: number): Promise<BreakdownRow[]> {
  const col = by === 'route' ? 'route_id' : 'client_id'
  const table = by === 'route' ? 'routes' : 'clients'
  const rows = await read((tx) => tx.rows(
    `SELECT e.${col} AS id, t.name, count(*)::int AS total, count(*) FILTER (WHERE e.decision = 'blocked')::int AS blocked, count(*) FILTER (WHERE e.decision = 'error')::int AS errors,
            coalesce(percentile_cont(0.95) WITHIN GROUP (ORDER BY e.latency_ms), 0)::float AS p95
       FROM request_events e LEFT JOIN ${table} t ON t.id = e.${col} WHERE e.environment_id = $1 AND e.${col} IS NOT NULL AND e.ts > now() - ($2 || ' minutes')::interval
      GROUP BY e.${col}, t.name ORDER BY total DESC LIMIT $3`, [envId, String(RANGES[range]), limit]))
  return rows.map((r) => ({ id: r.id, name: r.name ?? '(deleted)', total: r.total, blocked: r.blocked, errors: r.errors, p95: Math.round(r.p95), errorRate: r.total ? r.errors / r.total : 0 }))
}
export const trafficByRoute = (envId: string, range: RangeKey = '1h', limit = 20) => breakdown(envId, range, 'route', limit)
export const topConsumers = (envId: string, range: RangeKey = '1h', limit = 10) => breakdown(envId, range, 'client', limit)

// ------------------------------------------------------------------ usage and live counters

/** Requests admitted through limits this UTC month for the whole workspace (what the plan quota counts). */
export async function monthlyUsage(workspaceId: string): Promise<number> {
  const r = await read((tx) => tx.one<{ n: number }>(
    `SELECT count(*)::int AS n FROM request_events e JOIN environments v ON v.id = e.environment_id
      WHERE v.workspace_id = $1 AND e.client_id IS NOT NULL AND e.decision <> 'blocked' AND e.ts >= date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`, [workspaceId]))
  return r?.n ?? 0
}

export interface LiveCounter { id: string; kind: 'rate' | 'quota'; label: string; used: number; limit: number; denied: number; windowLabel: string }

/** Counters derived from the request log (eventually consistent, a minute or so behind the gateway's own counters). */
export async function liveCounters(envId: string): Promise<LiveCounter[]> {
  return read(async (tx) => {
    const out: LiveCounter[] = []
    const scoped = (params: unknown[], clientId: string | null, routeId: string | null) => {
      let sql = ''
      if (clientId) { params.push(clientId); sql += ` AND client_id = $${params.length}` }
      if (routeId) { params.push(routeId); sql += ` AND route_id = $${params.length}` }
      return sql
    }
    const rate = await tx.rows(`SELECT p.*, c.name AS cn, r.name AS rn FROM rate_limit_policies p LEFT JOIN clients c ON c.id = p.client_id LEFT JOIN routes r ON r.id = p.route_id WHERE p.environment_id = $1`, [envId])
    for (const p of rate) {
      const params: unknown[] = [envId, String(p.window_seconds)]
      const filt = scoped(params, p.client_id, p.route_id)
      const r = await tx.one<any>(
        `SELECT count(*) FILTER (WHERE decision <> 'blocked')::int AS used, count(*) FILTER (WHERE reason = 'rate_limited')::int AS denied
           FROM request_events WHERE environment_id = $1 AND ts > now() - ($2 || ' seconds')::interval AND client_id IS NOT NULL${filt}`, params)
      out.push({ id: p.id, kind: 'rate', label: p.scope === 'default' ? 'Environment default' : [p.cn, p.rn].filter(Boolean).join(' on '), used: r?.used ?? 0, limit: p.limit_count, denied: r?.denied ?? 0, windowLabel: `${p.window_seconds}s` })
    }
    const quotas = await tx.rows(`SELECT q.*, c.name AS cn, r.name AS rn FROM quota_policies q LEFT JOIN clients c ON c.id = q.client_id LEFT JOIN routes r ON r.id = q.route_id WHERE q.environment_id = $1`, [envId])
    for (const q of quotas) {
      const start = q.period === 'day' ? `date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'` : `date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`
      const params: unknown[] = [envId]
      const filt = scoped(params, q.client_id, q.route_id)
      const r = await tx.one<any>(
        `SELECT count(*) FILTER (WHERE decision <> 'blocked')::int AS used, count(*) FILTER (WHERE reason = 'quota_exceeded')::int AS denied FROM request_events WHERE environment_id = $1 AND ts >= ${start} AND client_id IS NOT NULL${filt}`, params)
      out.push({ id: q.id, kind: 'quota', label: [q.cn, q.rn].filter(Boolean).join(' on '), used: r?.used ?? 0, limit: Number(q.max_requests), denied: r?.denied ?? 0, windowLabel: q.period === 'day' ? 'today (UTC)' : 'this month (UTC)' })
    }
    return out
  })
}

// ------------------------------------------------------------------ retention

/** Deletes events older than each workspace's plan retention. Returns the rows removed. */
export async function purgeExpiredEvents(): Promise<number> {
  const r = await run((tx) => tx.query(
    `DELETE FROM request_events e USING environments v, workspaces w, plans p
      WHERE v.id = e.environment_id AND w.id = v.workspace_id AND p.id = w.plan_id AND e.ts < now() - ((p.limits->>'log_retention_days')::int || ' days')::interval`))
  return r.rowCount ?? 0
}
