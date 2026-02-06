import { kv } from './kv'
import { DomainError } from './errors'

export interface RateResult { allowed: boolean; limit: number; remaining: number; resetSeconds: number }

/** Sliding-window counter (weighted previous window). Approximate by design. */
export function rateLimit(scope: string, id: string, limit: number, windowSeconds: number): RateResult {
  const now = Date.now()
  const win = Math.floor(now / 1000 / windowSeconds)
  const elapsed = (now / 1000 - win * windowSeconds) / windowSeconds
  const count = kv.incr(`rl:${scope}:${id}:${win}`, windowSeconds * 2)
  const prev = Number(kv.get(`rl:${scope}:${id}:${win - 1}`) ?? 0)
  const weighted = count + prev * (1 - elapsed)
  return { allowed: weighted <= limit, limit, remaining: Math.max(0, Math.floor(limit - weighted)), resetSeconds: Math.max(1, Math.ceil(windowSeconds * (1 - elapsed))) }
}

export function enforceRateLimit(scope: string, id: string, limit: number, windowSeconds: number) {
  const r = rateLimit(scope, id, limit, windowSeconds)
  if (!r.allowed) throw new DomainError('RATE_LIMITED', 'Too many requests. Try again shortly.', { retry_after: r.resetSeconds })
  return r
}
