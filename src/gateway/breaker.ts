/** Per-upstream circuit breaker: opens after 5 consecutive failures, stays open 15 s, then lets 3 probes through. */
export class CircuitBreaker {
  private failures = 0
  private openedAt = 0
  private probes = 0
  constructor(private threshold = 5, private cooldownMs = 15_000, private probeLimit = 3) {}

  state(now = Date.now()): 'closed' | 'open' | 'half_open' {
    if (this.failures < this.threshold) return 'closed'
    return now - this.openedAt >= this.cooldownMs ? 'half_open' : 'open'
  }

  /** Returns false when the request must be rejected without touching the upstream. */
  allow(now = Date.now()): boolean {
    const s = this.state(now)
    if (s === 'closed') return true
    if (s === 'open') return false
    if (this.probes >= this.probeLimit) return false
    this.probes++
    return true
  }

  success() { this.failures = 0; this.probes = 0 }

  failure(now = Date.now()) {
    this.failures++
    if (this.failures >= this.threshold) { this.openedAt = now; this.probes = 0 }
  }
}
