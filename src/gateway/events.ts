import type { GatewayEvent } from '@/core/types'

export type EventSink = (events: GatewayEvent[]) => Promise<void>

/**
 * Bounded buffer between the request path and the ingest endpoint. When it is full the oldest event is dropped
 * and counted: losing a log line is preferable to slowing or failing a request.
 */
export class EventEmitter {
  private buf: GatewayEvent[] = []
  dropped = 0
  private timer: ReturnType<typeof setInterval> | null = null
  private flushing = false

  constructor(private sink: EventSink, private opts: { capacity?: number; batchSize?: number; intervalMs?: number } = {}) {}

  emit(e: GatewayEvent) {
    const cap = this.opts.capacity ?? 50_000
    if (this.buf.length >= cap) { this.buf.shift(); this.dropped++ }
    this.buf.push(e)
    if (this.buf.length >= (this.opts.batchSize ?? 1000)) void this.flush()
  }

  start() {
    this.timer ??= setInterval(() => void this.flush(), this.opts.intervalMs ?? 2000)
    this.timer.unref?.()
  }

  async stop() {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    await this.flush()
  }

  get pending() { return this.buf.length }

  async flush() {
    if (this.flushing || this.buf.length === 0) return
    this.flushing = true
    const batch = this.buf.splice(0, this.opts.batchSize ?? 1000)
    try {
      await this.sink(batch)
    } catch {
      // Put the batch back (ahead of newer events) and retry on the next tick; the capacity limit still applies.
      this.buf.unshift(...batch)
      const cap = this.opts.capacity ?? 50_000
      if (this.buf.length > cap) { this.dropped += this.buf.length - cap; this.buf.splice(0, this.buf.length - cap) }
    } finally {
      this.flushing = false
    }
  }
}
