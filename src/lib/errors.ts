export type ErrorCode =
  | 'UNAUTHENTICATED' | 'FORBIDDEN' | 'NOT_FOUND' | 'VALIDATION' | 'CONFLICT' | 'RATE_LIMITED'
  | 'PLAN_LIMIT_EXCEEDED' | 'LAST_OWNER' | 'TOKEN_INVALID' | 'TOKEN_EXPIRED' | 'TOKEN_USED' | 'ACCOUNT_LOCKED'
  | 'REAUTH_REQUIRED' | 'STALE_ETAG' | 'EMAIL_NOT_VERIFIED' | 'ACCOUNT_DEACTIVATED' | 'PASSWORD_REQUIRED'
  | 'UPSTREAM_IN_USE' | 'RANGE_TOO_WIDE' | 'INTERNAL'

const STATUS: Record<ErrorCode, number> = {
  UNAUTHENTICATED: 401, FORBIDDEN: 403, NOT_FOUND: 404, VALIDATION: 422, CONFLICT: 409, RATE_LIMITED: 429,
  PLAN_LIMIT_EXCEEDED: 402, LAST_OWNER: 409, TOKEN_INVALID: 400, TOKEN_EXPIRED: 410, TOKEN_USED: 409, ACCOUNT_LOCKED: 423,
  REAUTH_REQUIRED: 403, STALE_ETAG: 412, EMAIL_NOT_VERIFIED: 403, ACCOUNT_DEACTIVATED: 403, PASSWORD_REQUIRED: 403,
  UPSTREAM_IN_USE: 409, RANGE_TOO_WIDE: 400, INTERNAL: 500,
}

export class DomainError extends Error {
  readonly status: number
  constructor(readonly code: ErrorCode, message: string, readonly extra: Record<string, unknown> = {}) {
    super(message)
    this.name = 'DomainError'
    this.status = STATUS[code]
  }
}

export const isDomainError = (e: unknown): e is DomainError => e instanceof DomainError

export const planLimit = (metric: string, limit: number, used: number) =>
  new DomainError('PLAN_LIMIT_EXCEEDED', `Your plan allows ${limit} ${metric}; ${used} in use. Upgrade to add more.`, { metric, limit, used })

/** RFC 9457 problem+json body. Unexpected errors expose only the request id. */
export function toProblem(e: unknown, requestId: string) {
  if (isDomainError(e)) {
    return {
      status: e.status,
      body: { type: `https://portico.example/problems/${e.code.toLowerCase()}`, title: e.message, status: e.status, detail: e.message, code: e.code, request_id: requestId, ...e.extra },
    }
  }
  return { status: 500, body: { type: 'https://portico.example/problems/internal', title: 'Internal error', status: 500, code: 'INTERNAL', request_id: requestId } }
}
