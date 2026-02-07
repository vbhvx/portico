import { Router } from '@/core/router'
import type { Snapshot, SnapshotKey, SnapshotRoute } from '@/core/types'
import { verifySnapshot, type SnapshotItem } from '@/lib/snapshot-sign'

export interface CompiledEnv {
  snapshot: Snapshot
  router: Router<SnapshotRoute>
  /** Active key id -> prefix, to check tokens against the key they were minted from. */
  keyById: Map<string, { prefix: string; key: SnapshotKey }>
  address: string
}

export type ApplyResult = { applied: true } | { applied: false; reason: 'stale' | 'bad_signature' | 'invalid_config' }

/** The gateway's in-memory view of all environments it serves. Immutable per environment; a new version replaces the old one atomically. */
export class GatewayState {
  readonly envs = new Map<string, CompiledEnv>()
  private byAddress = new Map<string, CompiledEnv>()
  lastApplyAt = 0

  constructor(private signingSecret: string) {}

  apply(item: SnapshotItem): ApplyResult {
    const cur = this.envs.get(item.environment_id)
    if (cur && item.version <= cur.snapshot.environment.version) return { applied: false, reason: 'stale' }
    if (!verifySnapshot(this.signingSecret, item.environment_id, item.snapshot, item.signature)) return { applied: false, reason: 'bad_signature' }
    let compiled: CompiledEnv
    try {
      const s = item.snapshot
      compiled = {
        snapshot: s,
        router: new Router(s.routes),
        keyById: new Map(Object.entries(s.keys).map(([prefix, key]) => [key.id, { prefix, key }])),
        address: `${s.environment.workspaceSlug}/${s.environment.name}`,
      }
    } catch {
      // A snapshot that cannot be compiled never replaces a working one.
      return { applied: false, reason: 'invalid_config' }
    }
    if (cur) this.byAddress.delete(cur.address)
    this.envs.set(item.environment_id, compiled)
    this.byAddress.set(compiled.address, compiled)
    this.lastApplyAt = Date.now()
    return { applied: true }
  }

  resolve(workspaceSlug: string, envName: string): CompiledEnv | undefined {
    return this.byAddress.get(`${workspaceSlug}/${envName}`)
  }

  appliedVersions(): Record<string, number> {
    return Object.fromEntries([...this.envs].map(([id, e]) => [id, e.snapshot.environment.version]))
  }

  get ready() { return this.envs.size > 0 }
}
