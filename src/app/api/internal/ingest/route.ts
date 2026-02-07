import { requireNode } from '@/lib/api/internal'
import { ok, problemResponse, requestIdOf } from '@/lib/api/problem'
import { DomainError } from '@/lib/errors'
import { ingestEvents } from '@/modules/analytics'

/** Request events from gateways: NDJSON, at-least-once, deduplicated by event id. */
export async function POST(req: Request) {
  const rid = requestIdOf(req)
  try {
    requireNode(req)
    const text = await req.text()
    if (text.length > 8_000_000) throw new DomainError('VALIDATION', 'Batch too large.')
    const events = text.split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l) } catch { return null } })
    return ok(await ingestEvents(events.filter((e) => e !== null)), rid, 202)
  } catch (e) { return problemResponse(e, rid) }
}
export const dynamic = 'force-dynamic'
