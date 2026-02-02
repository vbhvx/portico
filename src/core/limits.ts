/** Token bucket math and effective-limit resolution. Pure, so the gateway, tests and the Explore demo share it. */
export interface Rule {
  /** Counter identity, e.g. "client:cl_1" or "route:rt_9". */
  key: string
  /** Where the rule came from, shown in the console and in 429 diagnostics. */
  source: 'plan' | 'default' | 'client' | 'route' | 'client_route'
  limit: number
  windowSeconds: number
  burst?: number | null
}

export const ratePerSecond = (r: Pick<Rule, 'limit' | 'windowSeconds'>) => r.limit / r.windowSeconds
export const capacity = (r: Pick<Rule, 'limit' | 'burst'>) => r.burst ?? r.limit

/** The lowest rate wins; ties go to the shorter window (stricter burst control). */
export function effectiveRule<T extends Pick<Rule, 'limit' | 'windowSeconds'>>(rules: T[]): T | null {
  let best: T | null = null
  for (const r of rules) {
    if (!best || ratePerSecond(r) < ratePerSecond(best) || (ratePerSecond(r) === ratePerSecond(best) && r.windowSeconds < best.windowSeconds)) best = r
  }
  return best
}

export interface Bucket { tokens: number; ts: number }

export interface TakeResult { ok: boolean; remaining: number; retryAfterSeconds: number; resetSeconds: number }

/** Refill then peek. Does not mutate. */
export function peekBucket(b: Bucket | undefined, rule: Rule, now: number): { tokens: number } {
  const cap = capacity(rule)
  if (!b) return { tokens: cap }
  const elapsed = Math.max(0, (now - b.ts) / 1000)
  return { tokens: Math.min(cap, b.tokens + elapsed * ratePerSecond(rule)) }
}

export function evaluate(tokens: number, rule: Rule): TakeResult {
  const rate = ratePerSecond(rule)
  const cap = capacity(rule)
  if (tokens >= 1) return { ok: true, remaining: Math.floor(tokens - 1), retryAfterSeconds: 0, resetSeconds: Math.ceil((cap - (tokens - 1)) / rate) }
  return { ok: false, remaining: 0, retryAfterSeconds: Math.max(1, Math.ceil((1 - tokens) / rate)), resetSeconds: Math.ceil((cap - tokens) / rate) }
}

export interface QuotaRule {
  key: string
  period: 'day' | 'month'
  max: number
  source: string
}

/** Start of the UTC calendar window containing `now`, and when it ends. */
export function quotaWindow(period: 'day' | 'month', now: number): { start: number; end: number } {
  const d = new Date(now)
  if (period === 'day') {
    const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())
    return { start, end: start + 86_400_000 }
  }
  return { start: Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1), end: Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) }
}
