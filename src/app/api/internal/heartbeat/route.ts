import { z } from 'zod'
import { requireNode } from '@/lib/api/internal'
import { ok, problemResponse, requestIdOf } from '@/lib/api/problem'
import { DomainError } from '@/lib/errors'
import { recordHeartbeat } from '@/modules/config/sync'

const body = z.object({ node_id: z.string().max(64), name: z.string().max(80), applied: z.record(z.string(), z.number()), dropped_events: z.number().int().min(0) })

export async function POST(req: Request) {
  const rid = requestIdOf(req)
  try {
    requireNode(req)
    const p = body.safeParse(await req.json().catch(() => null))
    if (!p.success) throw new DomainError('VALIDATION', 'Bad heartbeat.')
    await recordHeartbeat(p.data)
    return ok({ ok: true }, rid)
  } catch (e) { return problemResponse(e, rid) }
}
export const dynamic = 'force-dynamic'
