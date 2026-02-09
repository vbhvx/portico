import { DangerAction } from '@/components/app/danger'
import { ActionForm, Check, Input, SubmitButton } from '@/components/ui/form'
import { EmptyState, Mono, PageHeader, StatusPill, Surface } from '@/components/ui/misc'
import { Table, Td, Th, THead, Tr } from '@/components/ui/table'
import { requireEnv } from '@/lib/server/session'
import { timeAgo } from '@/lib/utils'
import { listUpstreams, type UpstreamRow } from '@/modules/config/upstreams'
import { can } from '@/modules/workspaces/rbac'
import { checkHealthAction, createUpstreamAction, deleteUpstreamAction, updateUpstreamAction } from './actions'

export const metadata = { title: 'Upstreams' }
export const dynamic = 'force-dynamic'

const HEALTH = { healthy: 'ok', degraded: 'warn', down: 'deny', unknown: 'neutral' } as const

function Fields({ u }: { u?: UpstreamRow }) {
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="Name" name="name" defaultValue={u?.name} required placeholder="orders-api" />
        <Input label="Base URL" name="base_url" defaultValue={u?.baseUrl} required placeholder="https://orders.internal.example.com" className="mono" />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Input label="Connect timeout (ms)" name="connect_timeout_ms" type="number" min={100} max={30000} defaultValue={u?.connectTimeoutMs ?? 3000} />
        <Input label="Health path (optional)" name="health_path" defaultValue={u?.healthPath ?? ''} placeholder="/healthz" className="mono" />
        <div className="self-end pb-2"><Check name="tls_verify" label="Verify TLS certificates" defaultChecked={u?.tlsVerify ?? true} /></div>
      </div>
    </>
  )
}

export default async function Upstreams({ params }: { params: Promise<{ ws: string; env: string }> }) {
  const { ws, env } = await params
  const { ctx } = await requireEnv(ws, env, 'config.read', 'upstreams')
  const rows = await listUpstreams(ctx.env.id)
  const canWrite = can(ctx.role, 'routes.write', ctx.env.kind)
  const hidden = <><input type="hidden" name="ws" value={ws} /><input type="hidden" name="env" value={env} /></>
  return (
    <>
      <PageHeader title="Upstreams" sub="The backend services Portico forwards to. A route points at one upstream." />
      {rows.length === 0 ? <EmptyState title="No upstreams yet">Register the base URL of a service. Use the bundled demo upstream at /api/demo-upstream to try things out.</EmptyState> : (
        <Table>
          <THead><Th>Name</Th><Th>Base URL</Th><Th>Health</Th><Th>Routes</Th><Th><span className="sr-only">Actions</span></Th></THead>
          <tbody>
            {rows.map((u) => (
              <Tr key={u.id}>
                <Td label="Name" className="font-medium">{u.name}</Td>
                <Td label="Base URL"><Mono className="break-all">{u.baseUrl}</Mono></Td>
                <Td label="Health"><StatusPill tone={HEALTH[u.healthState]}>{u.healthState}</StatusPill>{u.healthCheckedAt && <span className="ml-2 text-xs text-muted">{timeAgo(u.healthCheckedAt)}</span>}</Td>
                <Td label="Routes" className="tabular-nums">{u.routeCount}</Td>
                <Td className="text-right">
                  <ActionForm action={checkHealthAction} className="inline space-y-0">{hidden}<input type="hidden" name="id" value={u.id} /><SubmitButton variant="ghost" size="sm" pendingLabel="Checking...">Check health</SubmitButton></ActionForm>
                </Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      )}
      {canWrite && rows.length > 0 && (
        <div className="mt-6 space-y-3">
          <h2 className="font-medium">Edit or remove</h2>
          {rows.map((u) => (
            <details key={u.id} className="rounded-lg border border-line bg-surface">
              <summary className="cursor-pointer px-4 py-3 text-sm font-medium">{u.name}</summary>
              <div className="space-y-5 border-t border-line p-4">
                <ActionForm action={updateUpstreamAction}>{hidden}<input type="hidden" name="id" value={u.id} /><Fields u={u} /><SubmitButton variant="secondary">Save changes</SubmitButton></ActionForm>
                <DangerAction action={deleteUpstreamAction} label="Delete upstream" title={`Delete ${u.name}`} description={u.routeCount ? `${u.routeCount} route(s) still use it, so this will be refused until they are moved or deleted.` : 'Routes can no longer point at it.'} typeName={u.name} fields={{ ws, env, id: u.id, expected: u.name }} />
              </div>
            </details>
          ))}
        </div>
      )}
      {canWrite ? (
        <Surface className="mt-8 p-5">
          <h2 className="mb-4 font-medium">Register an upstream</h2>
          <ActionForm action={createUpstreamAction} resetOnSuccess>{hidden}<Fields /><SubmitButton pendingLabel="Registering...">Register upstream</SubmitButton></ActionForm>
          <p className="mt-3 text-xs text-muted">Upstream addresses are checked: loopback, private, link-local and cloud-metadata ranges are refused unless this deployment allows private upstreams for local development.</p>
        </Surface>
      ) : <p className="mt-6 text-sm text-ink-2">Your role is read-only here{ctx.role === 'developer' ? ' (developers change staging only)' : ''}.</p>}
    </>
  )
}
