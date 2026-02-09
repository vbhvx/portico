import { PageHeader, Surface } from '@/components/ui/misc'
import { requireEnv } from '@/lib/server/session'
import { can } from '@/modules/workspaces/rbac'
import { sendTestAction } from './actions'
import { Tester } from './tester'

export const metadata = { title: 'Test request' }
export const dynamic = 'force-dynamic'

export default async function TestPage({ params, searchParams }: { params: Promise<{ ws: string; env: string }>; searchParams: Promise<{ path?: string; method?: string }> }) {
  const { ws, env } = await params
  const sp = await searchParams
  const { ctx } = await requireEnv(ws, env, 'config.read', 'test')
  const allowed = can(ctx.role, 'tester.use', ctx.env.kind)
  return (
    <>
      <PageHeader title="Test request" sub="Sends a real request through the running gateway, so it is authenticated, limited and logged like any client call." />
      {allowed ? (
        <Surface className="max-w-2xl p-5"><Tester action={sendTestAction} ws={ws} env={env} defaults={{ method: sp.method ?? 'GET', path: sp.path ?? '/' }} /></Surface>
      ) : <p className="text-ink-2">Your role cannot send test requests{ctx.role === 'developer' ? ' in production. Switch to staging.' : '.'}</p>}
    </>
  )
}
