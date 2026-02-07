import { requireNode } from '@/lib/api/internal'
import { ok, problemResponse, requestIdOf } from '@/lib/api/problem'
import { waitForSnapshots } from '@/modules/config/sync'

/** Gateways pull config here: everything newer than `cursor`, holding up to `wait_ms` for a change (long poll). */
export async function GET(req: Request) {
  const rid = requestIdOf(req)
  try {
    requireNode(req)
    const u = new URL(req.url)
    return ok(await waitForSnapshots(Math.max(0, Number(u.searchParams.get('cursor') ?? 0) || 0), Number(u.searchParams.get('wait_ms') ?? 0) || 0), rid)
  } catch (e) { return problemResponse(e, rid) }
}
export const dynamic = 'force-dynamic'
