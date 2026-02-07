import { randomUUID } from 'node:crypto'
import { MemoryCounterStore, type CounterStore } from './counters'
import { EventEmitter, type EventSink } from './events'
import { createGateway } from './handler'
import { UpstreamPool } from './proxy'
import { GatewayState } from './state'

export interface GatewayConfig {
  snapshotSigningSecret: string
  keyPepper: string
  allowPrivateUpstreams: boolean
  sink: EventSink
  counters?: CounterStore
  maxInflight?: number
  now?: () => number
  nodeId?: string
}

/** Wires the gateway pieces together. Used by the process entry point and by integration tests. */
export function buildGateway(cfg: GatewayConfig) {
  const state = new GatewayState(cfg.snapshotSigningSecret)
  const counters = cfg.counters ?? new MemoryCounterStore()
  const emitter = new EventEmitter(cfg.sink)
  const pool = new UpstreamPool(cfg.allowPrivateUpstreams)
  const gw = createGateway({ state, counters, emitter, pool, keyPepper: cfg.keyPepper, maxInflight: cfg.maxInflight, now: cfg.now })
  return { state, counters, emitter, pool, gw, nodeId: cfg.nodeId ?? `gwn_${randomUUID().slice(0, 8)}` }
}
