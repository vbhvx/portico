import { env } from '@/lib/env'
import { safeEqual } from '@/lib/crypto'
import { DomainError } from '@/lib/errors'

/** Gateway nodes and the scheduler authenticate with a shared secret; everything else on /api/internal is closed. */
export function requireNode(req: Request) {
  const m = /^Bearer\s+(\S+)$/i.exec(req.headers.get('authorization') ?? '')
  if (!m || !safeEqual(m[1]!, env().GATEWAY_NODE_SECRET)) throw new DomainError('UNAUTHENTICATED', 'Invalid node credential.')
}
