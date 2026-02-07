import { NextResponse, type NextRequest } from 'next/server'
import { cookies } from 'next/headers'
import { SESSION_COOKIE } from '@/lib/server/session'
import { getSessionUser } from '@/modules/identity'
import { resolveEnv, resolveWorkspace } from '@/modules/workspaces'
import { listRoutes } from '@/modules/config/routes'
import { listClients } from '@/modules/config/clients'
import { isDomainError } from '@/lib/errors'

export const dynamic = 'force-dynamic'

/** Routes and clients of one environment for the Cmd+K palette. Session cookie, read-only, membership checked. */
export async function GET(req: NextRequest) {
  const auth = await getSessionUser((await cookies()).get(SESSION_COOKIE())?.value)
  if (!auth || auth.session.mfaPending) return NextResponse.json([], { status: 401 })
  const ws = req.nextUrl.searchParams.get('ws') ?? ''
  const env = req.nextUrl.searchParams.get('env') ?? ''
  try {
    const ctx = await resolveEnv(await resolveWorkspace({ id: auth.user.id, displayName: auth.user.displayName }, ws), env)
    const base = `/app/w/${ws}/e/${ctx.env.name}`
    const [routes, clients] = await Promise.all([listRoutes(ctx.env.id), listClients(ctx.env.id)])
    return NextResponse.json([
      ...routes.slice(0, 100).map((r) => ({ label: `${r.name}  ${r.pathPattern}`, href: `${base}/routes/${r.id}`, kind: 'Route' })),
      ...clients.slice(0, 100).map((c) => ({ label: c.name, href: `${base}/clients/${c.id}`, kind: 'Client' })),
    ])
  } catch (e) {
    if (isDomainError(e)) return NextResponse.json([], { status: 404 })
    throw e
  }
}
