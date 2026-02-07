import { NextResponse, type NextRequest } from 'next/server'
import { cookies } from 'next/headers'
import { SESSION_COOKIE } from '@/lib/server/session'
import { getSessionUser } from '@/modules/identity'
import { resolveEnv, resolveWorkspace } from '@/modules/workspaces'
import { propagationFor } from '@/modules/config/sync'
import { isDomainError } from '@/lib/errors'

export const dynamic = 'force-dynamic'

/** Polled by the config version badge: the environment's version and how many gateways have applied it. */
export async function GET(req: NextRequest) {
  const auth = await getSessionUser((await cookies()).get(SESSION_COOKIE())?.value)
  if (!auth || auth.session.mfaPending) return NextResponse.json({}, { status: 401 })
  try {
    const ctx = await resolveEnv(await resolveWorkspace({ id: auth.user.id, displayName: auth.user.displayName }, req.nextUrl.searchParams.get('ws') ?? ''), req.nextUrl.searchParams.get('env') ?? '')
    return NextResponse.json({ version: ctx.env.configVersion, ...(await propagationFor(ctx.env.id)) })
  } catch (e) {
    if (isDomainError(e)) return NextResponse.json({}, { status: 404 })
    throw e
  }
}
