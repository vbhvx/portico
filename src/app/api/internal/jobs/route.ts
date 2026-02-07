import { env } from '@/lib/env'
import { safeEqual } from '@/lib/crypto'
import { ok, problemResponse, requestIdOf } from '@/lib/api/problem'
import { DomainError } from '@/lib/errors'
import { runAllJobs } from '@/modules/jobs'

/** Scheduler hook (same jobs as `npm run worker`). Disabled unless CRON_SECRET is set. */
export async function POST(req: Request) {
  const rid = requestIdOf(req)
  try {
    const secret = env().CRON_SECRET
    if (!secret) return new Response(JSON.stringify({ title: 'Jobs endpoint is not configured', status: 503 }), { status: 503, headers: { 'content-type': 'application/problem+json' } })
    const m = /^Bearer\s+(\S+)$/i.exec(req.headers.get('authorization') ?? '')
    if (!m || !safeEqual(m[1]!, secret)) throw new DomainError('UNAUTHENTICATED', 'Invalid secret.')
    return ok(await runAllJobs(), rid)
  } catch (e) { return problemResponse(e, rid) }
}
export const dynamic = 'force-dynamic'
