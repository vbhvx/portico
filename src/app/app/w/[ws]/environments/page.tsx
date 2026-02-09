import Link from 'next/link'
import { DangerAction } from '@/components/app/danger'
import { ActionForm, Select, SubmitButton } from '@/components/ui/form'
import { PageHeader, StatusPill, Surface } from '@/components/ui/misc'
import { requireWorkspace } from '@/lib/server/session'
import { timeAgo } from '@/lib/utils'
import { listNodes } from '@/modules/config/sync'
import { listEnvironments } from '@/modules/workspaces'
import { can } from '@/modules/workspaces/rbac'
import { limiterModeAction, rotateSigningAction } from './actions'

export const metadata = { title: 'Environments' }
export const dynamic = 'force-dynamic'

export default async function Environments({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params
  const { ctx } = await requireWorkspace(ws, undefined, 'environments')
  const [envs, nodes] = await Promise.all([listEnvironments(ctx.workspace.id), listNodes()])
  const admin = can(ctx.role, 'workspace.settings')
  return (
    <>
      <PageHeader title="Environments" sub="Production and staging each have their own routes, clients, keys, limits and config version. A key from one never works in the other." />
      <div className="grid gap-6 lg:grid-cols-2">
        {envs.map((e) => (
          <Surface key={e.id} className="p-5">
            <div className="flex items-center justify-between"><h2 className="text-lg font-medium capitalize">{e.name}</h2><span className="mono text-sm text-ink-2">config v{e.configVersion}</span></div>
            <p className="mt-2 text-sm">{e.nodes.total === 0 ? <StatusPill>No gateway connected</StatusPill> : e.nodes.applied === e.nodes.total ? <StatusPill tone="ok">Applied on {e.nodes.applied}/{e.nodes.total} gateways</StatusPill> : <StatusPill tone="warn">{e.nodes.applied}/{e.nodes.total} gateways have the latest</StatusPill>}</p>
            <p className="mt-3 text-sm text-ink-2">Gateway address (local): <span className="mono">/w/{ctx.workspace.slug}/{e.name}/...</span></p>
            <Link href={`/app/w/${ws}/e/${e.name}/dashboard`} className="mt-3 inline-block text-sm font-medium underline underline-offset-2">Open {e.name}</Link>
            {admin && (
              <div className="mt-5 space-y-4 border-t border-line pt-4">
                <ActionForm action={limiterModeAction}><input type="hidden" name="ws" value={ws} /><input type="hidden" name="env" value={e.name} />
                  <Select label="If the limiter cannot be reached" name="mode" defaultValue={e.onLimiterFailure} options={[{ value: 'fail_open', label: 'Let requests through (fail open)' }, { value: 'fail_closed', label: 'Refuse requests (fail closed)' }]} hint="Stored and published to gateways. This build's in-process limiter cannot fail, so the setting has no effect yet." />
                  <SubmitButton variant="secondary" size="sm">Save</SubmitButton></ActionForm>
                <DangerAction action={rotateSigningAction} label="Rotate token signing key" title="Rotate the access-token signing key" description="Tokens issued so far stop working immediately; clients exchange their keys again." fields={{ ws, env: e.name }} />
              </div>
            )}
          </Surface>
        ))}
      </div>
      <section className="mt-8" aria-labelledby="nodes"><h2 id="nodes" className="mb-2 font-medium">Gateway nodes</h2>
        {nodes.length === 0 ? <Surface className="p-4 text-sm text-ink-2">No gateway has reported in. Start one with <span className="mono">npm run gateway</span>; it appears here within a few seconds.</Surface> : (
          <Surface className="divide-y divide-line text-sm">{nodes.map((n) => <div key={n.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"><span className="font-medium">{n.name}</span><span className="text-ink-2">last seen {timeAgo(n.lastHeartbeatAt)}, dropped events {n.droppedEvents}</span>{n.alive ? <StatusPill tone="ok">alive</StatusPill> : <StatusPill tone="deny">silent</StatusPill>}</div>)}</Surface>
        )}
      </section>
    </>
  )
}
