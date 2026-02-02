/** The compiled, immutable configuration a gateway node serves from memory. */
export interface SnapshotRoute {
  id: string
  name: string
  host: string | null
  pathPattern: string
  methods: string[]
  upstreamId: string
  stripPrefix: string | null
  timeoutMs: number
  requiredScopes: string[]
  authMode: 'key' | 'token' | 'either' | 'none'
  forwardAuth: boolean
  maxBodyBytes: number
  enabled: boolean
}

export interface SnapshotUpstream { id: string; name: string; baseUrl: string; connectTimeoutMs: number; tlsVerify: boolean }
export interface SnapshotClient { id: string; name: string; status: 'active' | 'suspended' | 'revoked'; scopes: string[]; planTier: 'standard' | 'premium' | 'internal' }
export interface SnapshotKey { id: string; clientId: string; hash: string; expiresAt: string | null; graceUntil: string | null; last4: string }
export interface SnapshotRatePolicy { scope: 'default' | 'client' | 'route' | 'client_route'; clientId: string | null; routeId: string | null; limit: number; windowSeconds: number; burst: number | null }
export interface SnapshotQuotaPolicy { clientId: string | null; routeId: string | null; period: 'day' | 'month'; max: number }

export interface Snapshot {
  schema: 1
  environment: {
    id: string
    workspaceId: string
    workspaceSlug: string
    name: 'production' | 'staging'
    version: number
    /** Plan caps applied by the gateway. */
    planMonthlyRequests: number
    planRatePerMinute: number
    onLimiterFailure: 'fail_open' | 'fail_closed'
  }
  upstreams: Record<string, SnapshotUpstream>
  routes: SnapshotRoute[]
  clients: Record<string, SnapshotClient>
  /** Active keys by 8-character prefix. */
  keys: Record<string, SnapshotKey>
  /** Revoked key prefixes (kept 90 days) so the gateway can say "revoked" rather than "invalid". */
  revoked: Record<string, string>
  rate: SnapshotRatePolicy[]
  quota: SnapshotQuotaPolicy[]
  jwt: { kid: string; publicKeyPem: string }
  createdAt: string
}

/** Rate limit per client for each client plan tier is derived from the workspace plan: standard x1, premium x10, internal x100. */
export const TIER_MULTIPLIER = { standard: 1, premium: 10, internal: 100 } as const

export interface GatewayEvent {
  id: string
  ts: string
  request_id: string
  environment_id: string
  route_id: string | null
  client_id: string | null
  key_id: string | null
  method: string
  path_template: string
  status: number
  decision: 'allowed' | 'blocked' | 'error'
  reason: string | null
  detail: Record<string, unknown> | null
  latency_ms: number
  upstream_ms: number | null
  bytes_in: number
  bytes_out: number
  ip_hash: string | null
}
