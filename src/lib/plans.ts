/** Plan catalogue for public pages. The database `plans` table is the source of truth for enforcement; a test keeps the two equal. */
export interface PlanInfo {
  id: 'free' | 'team' | 'scale'
  name: string
  priceCents: number
  tagline: string
  limits: { max_routes: number; max_clients: number; monthly_requests: number; log_retention_days: number; rate_per_minute: number }
}

export const PLANS: PlanInfo[] = [
  { id: 'free', name: 'Free', priceCents: 0, tagline: 'One service, a few clients, enough to run it for real.', limits: { max_routes: 3, max_clients: 5, monthly_requests: 100000, log_retention_days: 7, rate_per_minute: 600 } },
  { id: 'team', name: 'Team', priceCents: 4900, tagline: 'Several services and partners, with a month of logs.', limits: { max_routes: 25, max_clients: 50, monthly_requests: 5000000, log_retention_days: 30, rate_per_minute: 6000 } },
  { id: 'scale', name: 'Scale', priceCents: 19900, tagline: 'Many clients, high volume, a quarter of history.', limits: { max_routes: 250, max_clients: 1000, monthly_requests: 50000000, log_retention_days: 90, rate_per_minute: 60000 } },
]
