import { TIER_MULTIPLIER, type Snapshot, type SnapshotClient, type SnapshotRoute } from '@/core/types'
import type { QuotaRule, Rule } from '@/core/limits'

/**
 * Every limit that applies to this (client, route) pair. The request must pass all of them, which is
 * equivalent to "the lowest of plan, default, client, route and client-route limits wins".
 */
export function rulesFor(s: Snapshot, client: SnapshotClient, route: SnapshotRoute): { rules: Rule[]; quotas: QuotaRule[] } {
  const rules: Rule[] = [{ key: `plan:${client.id}`, source: 'plan', limit: s.environment.planRatePerMinute * TIER_MULTIPLIER[client.planTier], windowSeconds: 60 }]
  for (const p of s.rate) {
    if (p.scope === 'default') rules.push({ key: `default:${client.id}`, source: 'default', limit: p.limit, windowSeconds: p.windowSeconds, burst: p.burst })
    else if (p.scope === 'client' && p.clientId === client.id) rules.push({ key: `client:${client.id}`, source: 'client', limit: p.limit, windowSeconds: p.windowSeconds, burst: p.burst })
    else if (p.scope === 'route' && p.routeId === route.id) rules.push({ key: `route:${route.id}`, source: 'route', limit: p.limit, windowSeconds: p.windowSeconds, burst: p.burst })
    else if (p.scope === 'client_route' && p.clientId === client.id && p.routeId === route.id) rules.push({ key: `pair:${client.id}:${route.id}`, source: 'client_route', limit: p.limit, windowSeconds: p.windowSeconds, burst: p.burst })
  }
  const quotas: QuotaRule[] = [{ key: `plan:${s.environment.workspaceId}`, period: 'month', max: s.environment.planMonthlyRequests, source: 'plan' }]
  for (const q of s.quota) {
    if (q.clientId === client.id && !q.routeId) quotas.push({ key: `qc:${client.id}`, period: q.period, max: q.max, source: 'client' })
    else if (q.routeId === route.id && !q.clientId) quotas.push({ key: `qr:${route.id}`, period: q.period, max: q.max, source: 'route' })
    else if (q.clientId === client.id && q.routeId === route.id) quotas.push({ key: `qp:${client.id}:${route.id}`, period: q.period, max: q.max, source: 'client_route' })
  }
  return { rules, quotas }
}
