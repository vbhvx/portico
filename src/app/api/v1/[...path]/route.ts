import { handleV1 } from '@/lib/api/v1'

type Ctx = { params: Promise<{ path: string[] }> }
const handler = async (req: Request, ctx: Ctx) => handleV1(req, (await ctx.params).path)
export { handler as GET, handler as POST, handler as PUT, handler as PATCH, handler as DELETE }
export const dynamic = 'force-dynamic'
