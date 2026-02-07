import type { GatewayEvent } from '@/core/types'
import type { SnapshotItem } from '@/lib/snapshot-sign'
import type { GatewayState } from './state'
import type { EventSink } from './events'

export interface ControlPlane {
  poll(cursor: number, waitMs: number, signal?: AbortSignal): Promise<{ cursor: number; items: SnapshotItem[] }>
  ingest: EventSink
  heartbeat(body: { node_id: string; name: string; applied: Record<string, number>; dropped_events: number }): Promise<void>
}

/** HTTP client for the console's internal endpoints, authenticated with the shared node credential. */
export function httpControlPlane(baseUrl: string, nodeSecret: string): ControlPlane {
  const auth = { authorization: `Bearer ${nodeSecret}` }
  return {
    async poll(cursor, waitMs, signal) {
      const res = await fetch(`${baseUrl}/api/internal/snapshot?cursor=${cursor}&wait_ms=${waitMs}`, { headers: auth, signal: signal ?? AbortSignal.timeout(waitMs + 10_000) })
      if (!res.ok) throw new Error(`snapshot ${res.status}`)
      return (await res.json()) as { cursor: number; items: SnapshotItem[] }
    },
    async ingest(events: GatewayEvent[]) {
      const res = await fetch(`${baseUrl}/api/internal/ingest`, {
        method: 'POST', headers: { ...auth, 'content-type': 'application/x-ndjson' }, body: events.map((e) => JSON.stringify(e)).join('\n'), signal: AbortSignal.timeout(10_000),
      })
      if (!res.ok) throw new Error(`ingest ${res.status}`)
    },
    async heartbeat(body) {
      await fetch(`${baseUrl}/api/internal/heartbeat`, { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(5000) })
    },
  }
}

/** Pull loop: applies new snapshots as they appear and reports what it applied. Backs off with jitter on errors; keeps serving the last good config. */
export function startSync(state: GatewayState, cp: ControlPlane, node: { id: string; name: string }, getDropped: () => number, opts: { waitMs?: number } = {}) {
  let stopped = false
  const ac = new AbortController()
  let cursor = 0
  const beat = () => cp.heartbeat({ node_id: node.id, name: node.name, applied: state.appliedVersions(), dropped_events: getDropped() }).catch(() => {})

  const loop = (async () => {
    let backoff = 500
    while (!stopped) {
      try {
        const r = await cp.poll(cursor, opts.waitMs ?? 15_000, ac.signal)
        let changed = false
        for (const item of r.items) if (state.apply(item).applied) changed = true
        cursor = r.cursor
        backoff = 500
        if (changed || !state.lastApplyAt) await beat()
      } catch {
        if (stopped) break
        await new Promise((res) => setTimeout(res, backoff + Math.random() * backoff))
        backoff = Math.min(30_000, backoff * 2)
      }
    }
  })()
  const hb = setInterval(() => void beat(), 10_000)
  hb.unref?.()
  return { async stop() { stopped = true; clearInterval(hb); ac.abort(); await loop.catch(() => {}) } }
}
