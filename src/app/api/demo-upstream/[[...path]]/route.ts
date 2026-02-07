import { echoResponse } from '@/lib/echo'

/** Bundled demo upstream so the first route works without running anything else. */
type Ctx = { params: Promise<{ path?: string[] }> }
const handle = async (req: Request, ctx: Ctx) => echoResponse(req, '/' + ((await ctx.params).path ?? []).join('/'))
export { handle as GET, handle as POST, handle as PUT, handle as PATCH, handle as DELETE }
export const dynamic = 'force-dynamic'
