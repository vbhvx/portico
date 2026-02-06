import { read, tx as run } from '@/lib/db'
import { env } from '@/lib/env'
import { signSnapshot, type SnapshotItem } from '@/lib/snapshot-sign'
import { newId } from '@/lib/ids'

/** Latest snapshot of every environment changed after `cursor`, signed for transport. */
export async function snapshotsSince(cursor: number): Promise<{ cursor: number; items: SnapshotItem[] }> {
  const rows = await read((tx) => tx.rows(
    `SELECT DISTINCT ON (environment_id) seq, environment_id, version, snapshot FROM config_versions WHERE seq > $1 ORDER BY environment_id, seq DESC LIMIT 500`, [cursor]))
  const max = await read((tx) => tx.one<{ m: number | null }>(`SELECT max(seq) AS m FROM config_versions WHERE seq > $1`, [cursor]))
  const items = rows.map((r) => {
    const { checksum, signature } = signSnapshot(env().SNAPSHOT_SIGNING_SECRET, r.environment_id, r.snapshot)
    return { environment_id: r.environment_id, version: Number(r.version), snapshot: r.snapshot, checksum, signature }
  })
  return { cursor: Number(max?.m ?? cursor), items }
}

/** Long-poll: returns as soon as there is something newer than the cursor, or after `waitMs`. */
export async function waitForSnapshots(cursor: number, waitMs: number) {
  const deadline = Date.now() + Math.min(Math.max(waitMs, 0), 25_000)
  for (;;) {
    const r = await snapshotsSince(cursor)
    if (r.items.length || Date.now() >= deadline) return r
    await new Promise((res) => setTimeout(res, 300))
  }
}

export async function recordHeartbeat(body: { node_id: string; name: string; applied: Record<string, number>; dropped_events: number }) {
  await run((tx) => tx.query(
    `INSERT INTO gateway_nodes (id, name, last_heartbeat_at, applied, dropped_events) VALUES ($1,$2,now(),$3,$4)
     ON CONFLICT (id) DO UPDATE SET name = $2, last_heartbeat_at = now(), applied = $3, dropped_events = $4`,
    [body.node_id.startsWith('gwn_') ? body.node_id : newId('gwn'), body.name.slice(0, 80), JSON.stringify(body.applied), body.dropped_events]))
}

export interface NodeRow { id: string; name: string; lastHeartbeatAt: Date; alive: boolean; applied: Record<string, number>; droppedEvents: number }

export async function listNodes(): Promise<NodeRow[]> {
  const rows = await read((tx) => tx.rows(`SELECT * FROM gateway_nodes WHERE last_heartbeat_at > now() - interval '1 day' ORDER BY last_heartbeat_at DESC LIMIT 20`))
  return rows.map((r) => ({ id: r.id, name: r.name, lastHeartbeatAt: r.last_heartbeat_at, alive: Date.now() - new Date(r.last_heartbeat_at).getTime() < 30_000, applied: r.applied, droppedEvents: Number(r.dropped_events) }))
}

export interface Propagation { state: 'none' | 'pending' | 'applied'; applied: number; total: number }

/** The propagation indicator: green ("applied") when every live gateway node has the environment's current config version. */
export async function propagationFor(envId: string): Promise<Propagation> {
  return read(async (tx) => {
    const e = await tx.one<{ config_version: number }>(`SELECT config_version FROM environments WHERE id = $1`, [envId])
    const nodes = await tx.rows(`SELECT applied FROM gateway_nodes WHERE last_heartbeat_at > now() - interval '30 seconds'`)
    const applied = nodes.filter((n) => Number(n.applied?.[envId] ?? 0) >= Number(e?.config_version ?? 0)).length
    return { state: nodes.length === 0 ? 'none' : applied === nodes.length ? 'applied' : 'pending', applied, total: nodes.length }
  })
}
