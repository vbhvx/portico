import { evaluate, peekBucket, quotaWindow, ratePerSecond, capacity, type Bucket, type QuotaRule, type Rule } from '@/core/limits'

export type LimitDecision =
  | { ok: true; limit: number; remaining: number; resetSeconds: number; source: string }
  | { ok: false; reason: 'rate_limited' | 'quota_exceeded'; limit: number; remaining: 0; retryAfterSeconds: number; resetSeconds: number; source: string; rule: string }

/** Counter authority. The in-memory implementation is single-process; a Redis store would implement the same interface with one Lua call. */
export interface CounterStore {
  /** Atomically: check every rule and quota, and consume one unit from each only when all of them allow the request. */
  take(rules: Rule[], quotas: QuotaRule[], now: number): Promise<LimitDecision>
  /** Current usage of a quota counter (used by tests and the live-counter readout). */
  quotaUsed(key: string, period: 'day' | 'month', now: number): number
}

export class MemoryCounterStore implements CounterStore {
  private buckets = new Map<string, Bucket>()
  private quotas = new Map<string, { windowStart: number; used: number }>()

  async take(rules: Rule[], quotas: QuotaRule[], now: number): Promise<LimitDecision> {
    this.sweep(now)
    // Quotas first: an exhausted quota is a harder block than a momentary rate limit.
    for (const q of quotas) {
      const w = quotaWindow(q.period, now)
      const cur = this.quotas.get(`${q.key}:${q.period}`)
      const used = cur && cur.windowStart === w.start ? cur.used : 0
      if (used >= q.max) {
        const retry = Math.max(1, Math.ceil((w.end - now) / 1000))
        return { ok: false, reason: 'quota_exceeded', limit: q.max, remaining: 0, retryAfterSeconds: retry, resetSeconds: retry, source: q.source, rule: `${q.period} quota` }
      }
    }
    const evals = rules.map((r) => ({ r, res: evaluate(peekBucket(this.buckets.get(r.key), r, now).tokens, r), tokens: peekBucket(this.buckets.get(r.key), r, now).tokens }))
    const denied = evals.filter((e) => !e.res.ok).sort((a, b) => b.res.retryAfterSeconds - a.res.retryAfterSeconds)[0]
    if (denied) {
      return { ok: false, reason: 'rate_limited', limit: denied.r.limit, remaining: 0, retryAfterSeconds: denied.res.retryAfterSeconds, resetSeconds: denied.res.resetSeconds, source: denied.r.source, rule: `${denied.r.limit}/${denied.r.windowSeconds}s` }
    }
    for (const e of evals) this.buckets.set(e.r.key, { tokens: e.tokens - 1, ts: now })
    for (const q of quotas) {
      const w = quotaWindow(q.period, now)
      const k = `${q.key}:${q.period}`
      const cur = this.quotas.get(k)
      this.quotas.set(k, cur && cur.windowStart === w.start ? { windowStart: w.start, used: cur.used + 1 } : { windowStart: w.start, used: 1 })
    }
    // Headers report the binding rule: the one with the fewest requests left.
    const tight = evals.length ? evals.reduce((a, b) => (b.res.remaining < a.res.remaining ? b : a)) : null
    if (!tight) return { ok: true, limit: 0, remaining: 0, resetSeconds: 0, source: 'none' }
    return { ok: true, limit: tight.r.limit, remaining: tight.res.remaining, resetSeconds: tight.res.resetSeconds, source: tight.r.source }
  }

  quotaUsed(key: string, period: 'day' | 'month', now: number): number {
    const cur = this.quotas.get(`${key}:${period}`)
    return cur && cur.windowStart === quotaWindow(period, now).start ? cur.used : 0
  }

  private lastSweep = 0
  /** Drop buckets that have fully refilled and sat idle, so memory follows active (client, route) pairs. */
  private sweep(now: number) {
    if (now - this.lastSweep < 60_000 && this.buckets.size < 200_000) return
    this.lastSweep = now
    for (const [k, b] of this.buckets) if (now - b.ts > 3_600_000) this.buckets.delete(k)
    for (const [k, q] of this.quotas) if (q.windowStart < now - 40 * 86_400_000) this.quotas.delete(k)
  }
}

export { ratePerSecond, capacity }
