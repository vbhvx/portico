import { DangerAction } from '@/components/app/danger'
import { ActionForm, Input, Select, SubmitButton } from '@/components/ui/form'
import { EmptyState, Meter, Mono, PageHeader, StatusPill, Surface } from '@/components/ui/misc'
import { Table, Td, Th, THead, Tr } from '@/components/ui/table'
import { requireEnv } from '@/lib/server/session'
import { liveCounters } from '@/modules/analytics'
import { listClients } from '@/modules/config/clients'
import { explainEffectiveLimit, listQuotas, listRatePolicies } from '@/modules/config/policies'
import { listRoutes } from '@/modules/config/routes'
import { can } from '@/modules/workspaces/rbac'
import { deleteQuotaAction, deleteRateAction, setQuotaAction, setRateAction } from './actions'

export const metadata = { title: 'Limits and quotas' }
export const dynamic = 'force-dynamic'

const perText = (w: number) => (w === 1 ? 'second' : w === 60 ? 'minute' : w === 3600 ? 'hour' : `${w} s`)

export default async function Limits({ params, searchParams }: { params: Promise<{ ws: string; env: string }>; searchParams: Promise<{ client?: string; route?: string }> }) {
  const { ws, env } = await params
  const sp = await searchParams
  const { ctx } = await requireEnv(ws, env, 'config.read', 'limits')
  const [rate, quotas, counters, clients, routes] = await Promise.all([listRatePolicies(ctx.env.id), listQuotas(ctx.env.id), liveCounters(ctx.env.id), listClients(ctx.env.id), listRoutes(ctx.env.id)])
  const canWrite = can(ctx.role, 'limits.write')
  const explain = sp.client && sp.route ? await explainEffectiveLimit(ctx.env.id, sp.client, sp.route).catch(() => null) : null
  const hidden = <><input type="hidden" name="ws" value={ws} /><input type="hidden" name="env" value={env} /></>
  const clientOpts = [{ value: '', label: 'Choose a client' }, ...clients.map((c) => ({ value: c.id, label: c.name }))]
  const routeOpts = [{ value: '', label: 'Choose a route' }, ...routes.map((r) => ({ value: r.id, label: `${r.name} (${r.pathPattern})` }))]
  const counterFor = (id: string) => counters.find((c) => c.id === id)
  return (
    <>
      <PageHeader title="Limits and quotas" sub="Every limit that applies to a request is checked, and the lowest one decides. Route limits cap the route for everyone; client limits cap a client across routes; a client-and-route limit caps one pair." />

      <section aria-labelledby="rates" className="mb-10">
        <h2 id="rates" className="mb-2 font-medium">Rate limits</h2>
        {rate.length === 0 ? <EmptyState title="No custom rate limits">Only the plan ceiling applies. Add a limit below to tighten a noisy client or protect a fragile route.</EmptyState> : (
          <Table><THead><Th>Applies to</Th><Th>Limit</Th><Th>Live, this window</Th><Th><span className="sr-only">Actions</span></Th></THead>
            <tbody>{rate.map((p) => { const c = counterFor(p.id); return (
              <Tr key={p.id}>
                <Td label="Applies to"><StatusPill tone="neutral">{p.scope.replace('_', ' and ')}</StatusPill> <span className="ml-1">{p.scope === 'default' ? 'every client' : [p.clientName, p.routeName].filter(Boolean).join(' on ')}</span></Td>
                <Td label="Limit" className="tabular-nums">{p.limit.toLocaleString('en-US')} per {perText(p.windowSeconds)}{p.burst ? `, burst ${p.burst}` : ''}</Td>
                <Td label="Live, this window"><div className="w-44"><Meter value={c?.used ?? 0} max={p.limit} label={`${p.scope} usage`} /><p className="mt-1 text-xs text-ink-2 tabular-nums">{c?.used ?? 0} of {p.limit}{c && c.denied > 0 && <span className="text-deny"> , {c.denied} refused</span>}</p></div></Td>
                <Td className="text-right">{canWrite && <DangerAction action={deleteRateAction} label="Remove" title="Remove this limit" description="Traffic falls back to the next limit that applies." fields={{ ws, env, id: p.id }} />}</Td>
              </Tr>) })}</tbody></Table>
        )}
        {canWrite && (
          <Surface className="mt-4 p-5">
            <h3 className="mb-3 font-medium">Add or change a rate limit</h3>
            <ActionForm action={setRateAction} resetOnSuccess>
              {hidden}
              <div className="grid gap-4 sm:grid-cols-2">
                <Select label="Applies to" name="scope" defaultValue="client_route" options={[{ value: 'client_route', label: 'One client on one route' }, { value: 'client', label: 'One client, all routes' }, { value: 'route', label: 'One route, all clients together' }, { value: 'default', label: 'Every client (environment default)' }]} />
                <div className="grid grid-cols-[1fr_8rem] gap-2"><Input label="Requests" name="limit" type="number" min={1} required placeholder="60" /><Select label="Per" name="per" defaultValue="minute" options={[{ value: 'second', label: 'second' }, { value: 'minute', label: 'minute' }, { value: 'hour', label: 'hour' }]} /></div>
                <Select label="Client" name="client_id" options={clientOpts} hint="Needed for the first two kinds." />
                <Select label="Route" name="route_id" options={routeOpts} hint="Needed for route and pair limits." />
              </div>
              <Input label="Burst (optional)" name="burst" type="number" min={1} hint="Most requests allowed at once. Defaults to the limit." />
              <SubmitButton pendingLabel="Saving...">Save limit</SubmitButton>
            </ActionForm>
          </Surface>
        )}
      </section>

      <section aria-labelledby="quotas" className="mb-10">
        <h2 id="quotas" className="mb-2 font-medium">Quotas</h2>
        {quotas.length === 0 ? <EmptyState title="No quotas">A quota caps total requests per UTC day or month. Add one to stop a runaway job from using the plan.</EmptyState> : (
          <Table><THead><Th>Applies to</Th><Th>Quota</Th><Th>Live usage</Th><Th><span className="sr-only">Actions</span></Th></THead>
            <tbody>{quotas.map((q) => { const c = counterFor(q.id); return (
              <Tr key={q.id}>
                <Td label="Applies to">{[q.clientName, q.routeName].filter(Boolean).join(' on ') || 'all'}</Td>
                <Td label="Quota" className="tabular-nums">{q.max.toLocaleString('en-US')} per {q.period}</Td>
                <Td label="Live usage"><div className="w-44"><Meter value={c?.used ?? 0} max={q.max} label="Quota usage" /><p className="mt-1 text-xs text-ink-2 tabular-nums">{(c?.used ?? 0).toLocaleString('en-US')} of {q.max.toLocaleString('en-US')} {c?.windowLabel}</p></div></Td>
                <Td className="text-right">{canWrite && <DangerAction action={deleteQuotaAction} label="Remove" title="Remove this quota" description="The plan's monthly allowance still applies." fields={{ ws, env, id: q.id }} />}</Td>
              </Tr>) })}</tbody></Table>
        )}
        {canWrite && (
          <Surface className="mt-4 p-5">
            <h3 className="mb-3 font-medium">Add or change a quota</h3>
            <ActionForm action={setQuotaAction} resetOnSuccess>
              {hidden}
              <div className="grid gap-4 sm:grid-cols-2">
                <Select label="Client" name="client_id" options={[{ value: '', label: 'Any client' }, ...clientOpts.slice(1)]} />
                <Select label="Route" name="route_id" options={[{ value: '', label: 'Any route' }, ...routeOpts.slice(1)]} />
                <Input label="Requests allowed" name="max_requests" type="number" min={1} required />
                <Select label="Per" name="period" defaultValue="day" options={[{ value: 'day', label: 'UTC day' }, { value: 'month', label: 'UTC month' }]} />
              </div>
              <SubmitButton pendingLabel="Saving...">Save quota</SubmitButton>
            </ActionForm>
          </Surface>
        )}
      </section>

      <section aria-labelledby="eff">
        <h2 id="eff" className="mb-2 font-medium">What applies to a client on a route</h2>
        <form method="get" className="flex flex-wrap items-end gap-3">
          <div className="w-56"><Select label="Client" name="client" defaultValue={sp.client ?? ''} options={clientOpts} /></div>
          <div className="w-64"><Select label="Route" name="route" defaultValue={sp.route ?? ''} options={routeOpts} /></div>
          <button className="h-10 rounded-md border border-line-strong bg-surface px-4 text-sm font-medium hover:bg-surface-2">Show</button>
        </form>
        {explain && (
          <Surface className="mt-3 p-4 text-sm">
            <p>Effective limit: <strong>{explain.effective ? `${explain.effective.limit.toLocaleString('en-US')} per ${perText(explain.effective.windowSeconds)}` : 'none'}</strong>{explain.effective && <> from the <Mono>{(explain.effective as { source: string }).source}</Mono> rule.</>}</p>
            <ul className="mt-2 space-y-1 text-ink-2">{explain.rules.map((r) => <li key={r.key}><Mono>{r.source}</Mono> {r.limit.toLocaleString('en-US')} per {perText(r.windowSeconds)}</li>)}{explain.quotas.map((q) => <li key={q.key}><Mono>{q.source}</Mono> quota {q.max.toLocaleString('en-US')} per {q.period}</li>)}</ul>
          </Surface>
        )}
      </section>
    </>
  )
}
