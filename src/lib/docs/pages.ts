import { BLOCK_REASONS, ERROR_REASONS, GATEWAY_ERRORS, REASON_HELP } from '@/core/contract'

export type Block =
  | { t: 'p'; text: string }
  | { t: 'h'; text: string }
  | { t: 'code'; lang?: string; text: string }
  | { t: 'ul'; items: string[] }
  | { t: 'table'; head: string[]; rows: string[][] }
  | { t: 'note'; text: string }

export interface DocPage { slug: string; title: string; summary: string; blocks: Block[] }

export const ENDPOINTS: { method: string; path: string; scope: string; text: string }[] = [
  { method: 'GET', path: '/healthz', scope: 'none', text: 'Liveness, checks the database.' },
  { method: 'POST', path: '/oauth/token', scope: 'a key', text: 'Exchange an API key for a 15-minute access token (client credentials).' },
  { method: 'GET', path: '/environments/{env}/upstreams', scope: 'config:read', text: 'List upstreams.' },
  { method: 'POST', path: '/environments/{env}/upstreams', scope: 'routes:write', text: 'Register an upstream.' },
  { method: 'PATCH', path: '/upstreams/{id}', scope: 'routes:write', text: 'Change an upstream.' },
  { method: 'DELETE', path: '/upstreams/{id}', scope: 'routes:write', text: 'Delete an upstream. 409 while routes use it.' },
  { method: 'GET', path: '/environments/{env}/routes', scope: 'config:read', text: 'List routes.' },
  { method: 'POST', path: '/environments/{env}/routes', scope: 'routes:write', text: 'Create a route. Returns the etag and config version.' },
  { method: 'GET', path: '/routes/{id}', scope: 'config:read', text: 'Read a route and its ETag.' },
  { method: 'PUT', path: '/routes/{id}', scope: 'routes:write', text: 'Replace a route. Send If-Match with the ETag; a stale one returns 412.' },
  { method: 'PATCH', path: '/routes/{id}', scope: 'routes:write', text: 'Same as PUT.' },
  { method: 'DELETE', path: '/routes/{id}', scope: 'routes:write', text: 'Delete a route.' },
  { method: 'POST', path: '/routes/{id}/enable', scope: 'routes:write', text: 'Switch a route on.' },
  { method: 'POST', path: '/routes/{id}/disable', scope: 'routes:write', text: 'Switch a route off.' },
  { method: 'POST', path: '/routes/{id}/test', scope: 'routes:write', text: 'Send a request through the gateway for this route.' },
  { method: 'GET', path: '/environments/{env}/clients', scope: 'config:read', text: 'List clients.' },
  { method: 'POST', path: '/environments/{env}/clients', scope: 'clients:write', text: 'Create a client. Honours Idempotency-Key.' },
  { method: 'GET', path: '/clients/{id}', scope: 'config:read', text: 'Read a client and its keys.' },
  { method: 'PATCH', path: '/clients/{id}', scope: 'clients:write', text: 'Change scopes or tier, or set status to suspended, active or revoked.' },
  { method: 'POST', path: '/clients/{id}/keys', scope: 'clients:write', text: 'Issue a key. The plaintext is in this response only. Honours Idempotency-Key.' },
  { method: 'POST', path: '/keys/{id}/rotate', scope: 'clients:write', text: 'Issue a replacement; the old key works for grace_minutes more.' },
  { method: 'DELETE', path: '/keys/{id}', scope: 'clients:write', text: 'Revoke a key now.' },
  { method: 'GET', path: '/environments/{env}/limits', scope: 'config:read', text: 'List rate limits and quotas.' },
  { method: 'PUT', path: '/environments/{env}/limits', scope: 'limits:write', text: 'Set a rate limit, or a quota with type: "quota".' },
  { method: 'DELETE', path: '/environments/{env}/limits/{id}', scope: 'limits:write', text: 'Remove a limit or quota.' },
  { method: 'GET', path: '/environments/{env}/logs', scope: 'logs:read', text: 'Request log, newest first. Filters: from, to, client_id, route_id, status, decision, reason, q. Seven days at most per call.' },
  { method: 'GET', path: '/environments/{env}/traffic/summary', scope: 'traffic:read', text: 'Totals, p50/p95/p99 latency, blocked reasons and a per-route breakdown. range=15m|1h|6h|24h|7d.' },
  { method: 'GET', path: '/environments/{env}/traffic/consumers', scope: 'traffic:read', text: 'Top consumers.' },
  { method: 'GET', path: '/workspace/audit', scope: 'audit:read', text: 'Audit log of configuration changes.' },
]

const errorRows = [...BLOCK_REASONS, ...ERROR_REASONS].map((c) => [c, String(GATEWAY_ERRORS[c].status), REASON_HELP[c] ?? GATEWAY_ERRORS[c].message])

export const DOCS: DocPage[] = [
  {
    slug: 'quick-start', title: 'Quick start', summary: 'From an empty workspace to a logged request in six steps.',
    blocks: [
      { t: 'p', text: 'This takes about ten minutes. The onboarding checklist in the console walks through the same steps and ticks them off as you go.' },
      { t: 'ul', items: [
        'Sign up and confirm your email. Creating clients and keys needs a confirmed address.',
        'Create a workspace. It comes with two environments, production and staging, each with its own routes, clients and config version.',
        'Register an upstream: a name and the base URL of your service, for example https://orders.internal.example.com. The console prefills a bundled demo upstream you can use first.',
        'Create a route that maps a public path to the upstream, for example GET /v1/orders/* with the required scope orders:read.',
        'Create a client with the scope orders:read, then issue a key. The key is shown once; copy it.',
        'Open Test request in the console, paste the key, send GET /v1/orders/42, then open the log record it produced.',
      ] },
      { t: 'h', text: 'Calling the gateway yourself' },
      { t: 'p', text: 'In local development the gateway listens on one port and addresses an environment by path. In a hosted setup each environment gets its own host name, such as acme-production.gw.example.com.' },
      { t: 'code', lang: 'sh', text: 'curl -i http://localhost:8080/w/acme/production/v1/orders/42 \\\n  -H "Authorization: Bearer pk_live_AbCd1234_<secret>"' },
      { t: 'p', text: 'Config changes reach the gateway within five seconds. The route page shows a propagation indicator that turns green when every running gateway has the new version.' },
    ],
  },
  {
    slug: 'routes-and-upstreams', title: 'Routes and upstreams', summary: 'How a path becomes a call to one of your services.',
    blocks: [
      { t: 'p', text: 'An upstream is a backend service: a name and a base URL. A route maps a public host, path pattern and set of methods to one upstream.' },
      { t: 'h', text: 'Path patterns' },
      { t: 'table', head: ['Pattern', 'Matches'], rows: [['/v1/orders', 'exactly that path'], ['/v1/orders/{id}', 'one extra segment, such as /v1/orders/42'], ['/v1/orders/*', 'the path itself and anything below it']] },
      { t: 'p', text: 'When several routes match, the most specific wins: a literal segment beats {param}, which beats *, compared from left to right. Two routes with the same shape, host and overlapping methods are rejected when you save, because the gateway could not choose between them.' },
      { t: 'h', text: 'Route settings' },
      { t: 'ul', items: [
        'Strip prefix: remove this start of the path before forwarding. With /v1 stripped, /v1/orders/42 reaches the upstream as /orders/42.',
        'Timeout: how long the gateway waits for the upstream, from 100 ms to 60 s. A slow upstream returns 504 upstream_timeout.',
        'Required scopes: every scope listed must be granted to the client, otherwise 403 scope_missing.',
        'Auth mode: key, token, either, or none for public routes.',
        'Forward authorization: off by default. The gateway removes Authorization and X-API-Key before forwarding and adds X-Portico-Client and X-Request-Id.',
      ] },
      { t: 'note', text: 'Upstream URLs are checked when you save them and again when the gateway connects. Loopback, private, link-local and cloud-metadata addresses are refused unless the deployment sets ALLOW_PRIVATE_UPSTREAMS for local development. Redirects from an upstream are returned to the caller, never followed.' },
    ],
  },
  {
    slug: 'keys-and-tokens', title: 'API keys and tokens', summary: 'Issuing, rotating and revoking credentials, and exchanging a key for a token.',
    blocks: [
      { t: 'p', text: 'A key belongs to exactly one client, and a client to exactly one environment. Keys look like pk_live_<8 character prefix>_<32 character secret>. Portico stores the prefix and a keyed hash of the secret, never the secret, so the full key is shown once at creation and cannot be shown again.' },
      { t: 'h', text: 'Rotation and revocation' },
      { t: 'ul', items: [
        'Rotate creates a new key that works immediately. The old key keeps working for the overlap you choose (15 minutes by default, up to 24 hours), then stops.',
        'Revoke stops a key now. Gateways drop it at the next config version, which is within five seconds.',
        'Suspending a client rejects all of its keys with 403 client_suspended.',
        'Revoke all keys is the emergency button. It asks for your password again if you signed in more than ten minutes ago.',
      ] },
      { t: 'h', text: 'Access tokens' },
      { t: 'p', text: 'A client can exchange a key for a short-lived access token, so the long-lived key never travels with every request. Tokens are EdDSA-signed JWTs that last 15 minutes. A token dies with the key it came from.' },
      { t: 'code', lang: 'sh', text: 'curl -s https://portico.example/api/v1/oauth/token \\\n  -H "Authorization: Bearer pk_live_AbCd1234_<secret>" \\\n  -d "grant_type=client_credentials&scope=orders:read"' },
      { t: 'code', lang: 'json', text: '{ "access_token": "eyJ...", "token_type": "Bearer", "expires_in": 900, "scope": "orders:read" }' },
      { t: 'p', text: 'Send the token as Authorization: Bearer on routes whose auth mode is token or either.' },
    ],
  },
  {
    slug: 'rate-limits-and-quotas', title: 'Rate limits and quotas', summary: 'How the effective limit is chosen and what a throttled caller sees.',
    blocks: [
      { t: 'p', text: 'A rate limit is a token bucket: it refills steadily and allows bursts up to its capacity. A quota is a count per UTC day or month. Both can be set for a client, for a route, or for one client on one route.' },
      { t: 'h', text: 'The lowest limit wins' },
      { t: 'p', text: 'A request must pass every limit that applies to it: the plan limit, the environment default, the client limit, the route limit and the client-and-route limit. In practice the lowest one decides. A workspace-wide monthly request quota comes from the plan.' },
      { t: 'table', head: ['Plan', 'Routes', 'Clients', 'Requests a month', 'Log retention'], rows: [['Free', '3', '5', '100,000', '7 days'], ['Team', '25', '50', '5,000,000', '30 days'], ['Scale', '250', '1,000', '50,000,000', '90 days']] },
      { t: 'h', text: 'What a throttled caller sees' },
      { t: 'code', lang: 'http', text: 'HTTP/1.1 429 Too Many Requests\nRetry-After: 12\nX-RateLimit-Limit: 60\nX-RateLimit-Remaining: 0\nX-RateLimit-Reset: 12\n\n{ "error": { "code": "rate_limited", "message": "...", "request_id": "..." } }' },
      { t: 'p', text: 'An exhausted quota returns the same 429 with the code quota_exceeded. The log record names which rule refused the request.' },
      { t: 'note', text: 'Counters live in the gateway process in this build. Several gateway instances would each count on their own; the design moves the counters to Redis so they are shared.' },
    ],
  },
  {
    slug: 'errors', title: 'Error contract', summary: 'Every refusal is JSON with a code you can act on.',
    blocks: [
      { t: 'p', text: 'The gateway never leaks an upstream error body on its own failures. Upstream 4xx and 5xx responses pass through untouched. Everything the gateway itself decides uses this envelope:' },
      { t: 'code', lang: 'json', text: '{ "error": { "code": "scope_missing", "message": "The client does not have the scope this route requires.", "request_id": "6f1c..." } }' },
      { t: 'table', head: ['Code', 'Status', 'What it means'], rows: errorRows },
      { t: 'p', text: 'The same request_id is in the X-Request-Id response header and on the log record in the console, so a caller can quote it and you can find the exact decision.' },
    ],
  },
  {
    slug: 'management-api', title: 'Management API', summary: 'Automate everything the console does with a management token.',
    blocks: [
      { t: 'p', text: 'The management API lives under /api/v1. Authenticate with a management token created in Security, Management API tokens: Authorization: Bearer pmt_... . Tokens are bound to one workspace and limited to the scopes you pick. The console itself uses server actions, not this API.' },
      { t: 'ul', items: [
        'Errors use application/problem+json with type, title, status, detail, code and request_id.',
        'Lists are cursor paged: ?limit=50&cursor=...; the response carries next_cursor.',
        'Create endpoints for clients and keys accept an Idempotency-Key header and replay the stored response for 24 hours.',
        'Route updates use optimistic concurrency: send If-Match with the ETag from the last read.',
        'Tokens are limited to 60 requests a minute each.',
      ] },
      { t: 'code', lang: 'http', text: 'POST /api/v1/environments/env_01H.../routes\nAuthorization: Bearer pmt_...\n\n{ "name": "orders-read", "path_pattern": "/v1/orders/*", "methods": ["GET"],\n  "upstream_id": "up_01H...", "required_scopes": ["orders:read"], "timeout_ms": 5000, "auth_mode": "either" }' },
      { t: 'code', lang: 'json', text: '{ "id": "rt_01H...", "etag": "W/\\"1\\"", "config_version": 42, "propagation": "pending" }' },
      { t: 'h', text: 'Endpoints' },
      { t: 'table', head: ['Method', 'Path', 'Needs', 'What it does'], rows: ENDPOINTS.map((e) => [e.method, `/api/v1${e.path}`, e.scope, e.text]) },
    ],
  },
]

export const docBySlug = (slug: string) => DOCS.find((d) => d.slug === slug)
