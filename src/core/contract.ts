/** The gateway error contract (SYSTEM_ARCH 7.7). Every denial is a JSON envelope with a machine-readable code. */
export const GATEWAY_ERRORS = {
  bad_request: { status: 400, message: 'The request could not be understood.' },
  credential_missing: { status: 401, message: 'This route needs an API key or access token.' },
  credential_invalid: { status: 401, message: 'The credential is not valid.' },
  credential_revoked: { status: 401, message: 'This key has been revoked.' },
  credential_expired: { status: 401, message: 'This credential has expired.' },
  scope_missing: { status: 403, message: 'The client does not have the scope this route requires.' },
  client_suspended: { status: 403, message: 'This client is suspended.' },
  route_disabled: { status: 403, message: 'This route is disabled.' },
  route_not_found: { status: 404, message: 'No route matches this request.' },
  body_too_large: { status: 413, message: 'The request body is larger than this route allows.' },
  rate_limited: { status: 429, message: 'Too many requests. Slow down and retry after the time given.' },
  quota_exceeded: { status: 429, message: 'The quota for this period is used up.' },
  upstream_error: { status: 502, message: 'The upstream service could not be reached or sent an invalid response.' },
  upstream_unavailable: { status: 503, message: 'The upstream service is temporarily unavailable.' },
  gateway_overloaded: { status: 503, message: 'The gateway is shedding load. Retry shortly.' },
  upstream_timeout: { status: 504, message: 'The upstream service did not answer in time.' },
} as const

export type GatewayErrorCode = keyof typeof GATEWAY_ERRORS

export const BLOCK_REASONS: GatewayErrorCode[] = [
  'credential_missing', 'credential_invalid', 'credential_revoked', 'credential_expired', 'scope_missing', 'client_suspended',
  'route_disabled', 'route_not_found', 'body_too_large', 'rate_limited', 'quota_exceeded',
]
export const ERROR_REASONS: GatewayErrorCode[] = ['upstream_error', 'upstream_unavailable', 'upstream_timeout', 'gateway_overloaded', 'bad_request']

export const REASON_HELP: Record<string, string> = {
  credential_missing: 'No Authorization or X-API-Key header was sent on a route that requires one.',
  credential_invalid: 'The key or token did not match any active credential for this environment.',
  credential_revoked: 'The key was revoked, or its rotation grace period ended.',
  credential_expired: 'The key or access token passed its expiry time.',
  scope_missing: 'The client is missing a scope the route requires. Add the scope on the client.',
  client_suspended: 'The client is suspended. Reactivate it on the client page.',
  route_disabled: 'The route matched but is switched off.',
  route_not_found: 'No route in this environment matches the host, method and path.',
  body_too_large: 'The body exceeded the route\'s maximum size.',
  rate_limited: 'The effective rate limit was reached. Retry after the Retry-After seconds, or raise the limit.',
  quota_exceeded: 'The daily or monthly quota is used up.',
}
