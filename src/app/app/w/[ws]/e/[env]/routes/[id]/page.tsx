import Link from 'next/link'
import { notFound } from 'next/navigation'
import { DangerAction } from '@/components/app/danger'
import { RouteFields } from '@/components/app/route-form'
import { ActionForm, SubmitButton } from '@/components/ui/form'
import { Dl, Mono, PageHeader, StatusPill, Surface } from '@/components/ui/misc'
import { buttonClass } from '@/components/ui/button'
import { requireEnv } from '@/lib/server/session'
import { isDomainError } from '@/lib/errors'
import { getRoute } from '@/modules/config/routes'
import { listUpstreams } from '@/modules/config/upstreams'
import { queryLogs } from '@/modules/analytics'
import { can } from '@/modules/workspaces/rbac'
import { ReasonBadge, StatusCode } from '@/components/ui/misc'
import { timeAgo } from '@/lib/utils'
import { deleteRouteAction, toggleRouteAction, updateRouteAction } from '../actions'

export const metadata = { title: 'Route' }
export const dynamic = 'force-dynamic'

export default async function RoutePage({ params, searchParams }: { params: Promise<{ ws: string; env: string; id: string }>; searchParams: Promise<{ created?: string }> }) {
  const { ws, env, id } = await params
  const { created } = await searchParams
  const { ctx } = await requireEnv(ws, env, 'config.read', 'routes')
  const route = await getRoute(ctx.env.id, id).catch((e) => { if (isDomainError(e)) notFound(); throw e })
  const [upstreams, recent] = await Promise.all([listUpstreams(ctx.env.id), queryLogs(ctx.env.id, { routeId: id, limit: 5, from: new Date(Date.now() - 7 * 86_400_000) })])
  const canWrite = can(ctx.role, 'routes.write', ctx.env.kind)
  const base = `/app/w/${ws}/e/${env}`
  const hidden = <><input type="hidden" name="ws" value={ws} /><input type="hidden" name="env" value={env} /><input type="hidden" name="id" value={id} /></>
  return (
    <>
      <p className="mb-2 text-sm"><Link href={`${base}/routes`} className="text-ink-2 underline underline-offset-2">Routes</Link> / {route.name}</p>
      <PageHeader title={route.name} sub={<><Mono>{route.methods.join(',')} {route.pathPattern}</Mono> to {route.upstreamName}</>}>
        <Link href={`${base}/test?path=${encodeURIComponent(route.pathPattern.replace(/\{[a-z0-9_]+\}/g, '1').replace(/\*$/, ''))}&method=${route.methods[0]}`} className={buttonClass('secondary')}>Test this route</Link>
        {canWrite && <ActionForm action={toggleRouteAction} className="space-y-0">{hidden}<input type="hidden" name="enable" value={route.enabled ? '0' : '1'} /><SubmitButton variant="secondary">{route.enabled ? 'Disable route' : 'Enable route'}</SubmitButton></ActionForm>}
      </PageHeader>
      {created && <p role="status" className="mb-4 rounded-md border border-ok/40 bg-ok-soft px-3 py-2 text-sm text-ok">Route created. The indicator above turns green once every gateway has it.</p>}
      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <Surface className="p-5">
          <h2 className="mb-4 font-medium">{canWrite ? 'Settings' : 'Settings (read-only)'}</h2>
          {canWrite ? (
            <ActionForm action={updateRouteAction}>
              {hidden}<input type="hidden" name="etag" value={route.etag} />
              <RouteFields route={route} upstreams={upstreams} />
              <SubmitButton pendingLabel="Saving...">Save changes</SubmitButton>
              <p className="text-xs text-muted">If someone else saves first, this form refuses with a conflict instead of overwriting their change.</p>
            </ActionForm>
          ) : (
            <Dl items={[['Host', route.host ?? 'any'], ['Strip prefix', route.stripPrefix ?? 'none'], ['Timeout', `${route.timeoutMs} ms`], ['Scopes', route.requiredScopes.join(' ') || 'none'], ['Credentials', route.authMode], ['State', route.enabled ? 'enabled' : 'disabled']]} />
          )}
        </Surface>
        <div className="space-y-6">
          <Surface className="p-5">
            <h2 className="mb-3 font-medium">Recent requests</h2>
            {recent.data.length === 0 ? <p className="text-sm text-ink-2">No requests through this route in the last 7 days.</p> : (
              <ul className="space-y-2 text-sm">{recent.data.map((l) => (
                <li key={l.id} className="flex items-center justify-between gap-2"><Link href={`${base}/logs/${l.id}`} className="flex items-center gap-2 hover:underline"><StatusCode status={l.status} /><span className="text-ink-2">{l.clientName ?? 'no client'}</span></Link><span className="flex items-center gap-2"><ReasonBadge decision={l.decision} reason={l.reason} /><span className="text-xs text-muted">{timeAgo(l.ts)}</span></span></li>
              ))}</ul>
            )}
            <Link href={`${base}/logs?route=${id}`} className="mt-3 inline-block text-sm underline underline-offset-2">Filter the log to this route</Link>
          </Surface>
          <Surface className="p-5">
            <h2 className="mb-2 font-medium">Config</h2>
            <p className="text-sm text-ink-2">ETag <Mono>{route.etag}</Mono>. <StatusPill tone={route.enabled ? 'ok' : 'neutral'}>{route.enabled ? 'enabled' : 'disabled'}</StatusPill></p>
          </Surface>
          {canWrite && <DangerAction action={deleteRouteAction} label="Delete route" title={`Delete ${route.name}`} description="Requests to this path will get 404 route_not_found within 5 seconds." typeName={route.name} fields={{ ws, env, id, expected: route.name }} />}
        </div>
      </div>
    </>
  )
}
