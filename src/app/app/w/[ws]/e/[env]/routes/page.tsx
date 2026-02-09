import Link from 'next/link'
import { RouteFields } from '@/components/app/route-form'
import { ActionForm, SubmitButton } from '@/components/ui/form'
import { EmptyState, Mono, PageHeader, StatusPill, Surface } from '@/components/ui/misc'
import { Table, Td, Th, THead, Tr } from '@/components/ui/table'
import { requireEnv } from '@/lib/server/session'
import { listRoutes } from '@/modules/config/routes'
import { listUpstreams } from '@/modules/config/upstreams'
import { can } from '@/modules/workspaces/rbac'
import { createRouteAction } from './actions'

export const metadata = { title: 'Routes' }
export const dynamic = 'force-dynamic'

export default async function Routes({ params }: { params: Promise<{ ws: string; env: string }> }) {
  const { ws, env } = await params
  const { ctx } = await requireEnv(ws, env, 'config.read', 'routes')
  const [routes, upstreams] = await Promise.all([listRoutes(ctx.env.id), listUpstreams(ctx.env.id)])
  const canWrite = can(ctx.role, 'routes.write', ctx.env.kind)
  const base = `/app/w/${ws}/e/${env}`
  return (
    <>
      <PageHeader title="Routes" sub="Each route maps a public host, path and methods to one upstream. The most specific match wins." />
      {routes.length === 0 ? (
        <EmptyState title="No routes yet" action={upstreams.length === 0 ? <Link href={`${base}/upstreams`} className="text-sm font-medium underline">Register an upstream first</Link> : undefined}>A route sends requests for a path such as /v1/orders/* to an upstream, after checking the key, scope and limits.</EmptyState>
      ) : (
        <Table>
          <THead><Th>Name</Th><Th>Methods and path</Th><Th>Upstream</Th><Th>Needs</Th><Th>Credentials</Th><Th>State</Th></THead>
          <tbody>{routes.map((r) => (
            <Tr key={r.id}>
              <Td label="Name"><Link href={`${base}/routes/${r.id}`} className="font-medium underline-offset-2 hover:underline">{r.name}</Link></Td>
              <Td label="Path"><Mono>{r.methods.join(',')} {r.host ? `${r.host}` : ''}{r.pathPattern}</Mono></Td>
              <Td label="Upstream">{r.upstreamName}</Td>
              <Td label="Needs">{r.requiredScopes.length ? <Mono>{r.requiredScopes.join(' ')}</Mono> : <span className="text-muted">no scope</span>}</Td>
              <Td label="Credentials">{r.authMode}</Td>
              <Td label="State">{r.enabled ? <StatusPill tone="ok">enabled</StatusPill> : <StatusPill tone="neutral">disabled</StatusPill>}</Td>
            </Tr>))}</tbody>
        </Table>
      )}
      {canWrite && upstreams.length > 0 ? (
        <Surface className="mt-8 p-5">
          <h2 className="mb-4 font-medium">New route</h2>
          <ActionForm action={createRouteAction}>
            <input type="hidden" name="ws" value={ws} /><input type="hidden" name="env" value={env} />
            <RouteFields upstreams={upstreams} />
            <SubmitButton pendingLabel="Creating...">Create route</SubmitButton>
          </ActionForm>
        </Surface>
      ) : !canWrite ? <p className="mt-6 text-sm text-ink-2">Your role is read-only here{ctx.role === 'developer' ? ': developers change staging only' : ''}.</p> : null}
    </>
  )
}
