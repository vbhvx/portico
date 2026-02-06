import { randomUUID } from 'node:crypto'
import { isDomainError, toProblem } from '@/lib/errors'

export const requestIdOf = (req: Request) => {
  const v = req.headers.get('x-request-id')
  return v && /^[\w-]{8,64}$/.test(v) ? v : randomUUID()
}

export function problemResponse(e: unknown, requestId: string): Response {
  const p = toProblem(e, requestId)
  if (!isDomainError(e)) console.error(JSON.stringify({ msg: 'unhandled', requestId, error: String(e) }))
  const headers: Record<string, string> = { 'content-type': 'application/problem+json', 'x-request-id': requestId }
  const retry = (p.body as any).retry_after
  if (retry) headers['retry-after'] = String(retry)
  return new Response(JSON.stringify(p.body), { status: p.status, headers })
}

export const ok = (body: unknown, requestId: string, status = 200, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { 'x-request-id': requestId, 'cache-control': 'no-store', ...headers } })
