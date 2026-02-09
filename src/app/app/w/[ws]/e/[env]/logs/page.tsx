import Link from 'next/link'
import { LiveTail } from '@/components/app/live-tail'
import { Button } from '@/components/ui/button'
import { Select, Input } from '@/components/ui/form'
import { EmptyState, Mono, PageHeader, ReasonBadge, StatusCode } from '@/components/ui/misc'
import { Table, Td, Th, THead, Tr } from '@/components/ui/table'
import { BLOCK_REASONS, ERROR_REASONS } from '@/core/contract'
import { requireEnv } from '@/lib/server/session'
import { formatTs } from '@/lib/utils'
import { isDomainError } from '@/lib/errors'
import { markChecklist } from '@/modules/onboarding'
import { queryLogs, RANGES, type RangeKey } from '@/modules/analytics'
import { listClients } from '@/modules/config/clients'
import { listRoutes } from '@/modules/config/routes'

export const metadata = { title: 'Logs' }
export const dynamic = 'force-dynamic'

type SP = { client?: string; route?: string; status?: string; decision?: string; reason?: string; q?: string; range?: string; cursor?: string }

export default async function Logs({ params, searchParams }: { params: Promise<{ ws: string; env: string }>; searchParams: Promise<SP> }) {
  const { ws, env } = await params
  const sp = await searchParams
  const { ctx, user } = await requireEnv(ws, env, 'logs.read', 'logs')
  const range = (sp.range && sp.range in RANGES ? sp.range : '1h') as RangeKey
  const [clients, routes] = await Promise.all([listClients(ctx.env.id), listRoutes(ctx.env.id)])
  let error: string | null = null
  let result: Awaited<ReturnType<typeof queryLogs>> = { data: [], nextCursor: null }
  try {
    result = await queryLogs(ctx.env.id, {
      from: new Date(Date.now() - RANGES[range] * 60_000), clientId: sp.client || undefined, routeId: sp.route || undefined,
      statusClass: sp.status && ['2', '3', '4', '5'].includes(sp.status) ? (Number(sp.status) as 2 | 3 | 4 | 5) : undefined,
      decision: (['allowed', 'blocked', 'error'] as const).find((d) => d === sp.decision), reason: sp.reason || undefined, q: sp.q || undefined, cursor: sp.cursor || null, limit: 50,
    })
  } catch (e) { if (isDomainError(e)) error = e.message; else throw e }
  if (result.data.length > 0 && !(user.preferences as any).checklist?.logSeen) await markChecklist(user.id, 'logSeen').catch(() => {})
  const base = `/app/w/${ws}/e/${env}`
  const keep = (over: Partial<SP>) => { const q = new URLSearchParams(); for (const [k, v] of Object.entries({ ...sp, ...over })) if (v) q.set(k, v as string); return `${base}/logs?${q}` }
  const tailFilters = ['decision', 'reason', 'client', 'route'].map((k) => (sp[k as keyof SP] ? `&${k}=${encodeURIComponent(sp[k as keyof SP]!)}` : '')).join('')
  return (
    <>
      <PageHeader title="Logs" sub="Every request the gateway decided, with the reason. Filters live in the URL, so you can share a filtered view." />
      <LiveTail ws={ws} env={env} filters={tailFilters} />
      <form method="get" className="mb-5 grid gap-3 rounded-lg border border-line bg-surface p-4 sm:grid-cols-2 lg:grid-cols-4" aria-label="Filters">
        <Select label="Client" name="client" defaultValue={sp.client ?? ''} options={[{ value: '', label: 'Any client' }, ...clients.map((c) => ({ value: c.id, label: c.name }))]} />
        <Select label="Route" name="route" defaultValue={sp.route ?? ''} options={[{ value: '', label: 'Any route' }, ...routes.map((r) => ({ value: r.id, label: r.name }))]} />
        <Select label="Status" name="status" defaultValue={sp.status ?? ''} options={[{ value: '', label: 'Any' }, { value: '2', label: '2xx' }, { value: '3', label: '3xx' }, { value: '4', label: '4xx' }, { value: '5', label: '5xx' }]} />
        <Select label="Decision" name="decision" defaultValue={sp.decision ?? ''} options={[{ value: '', label: 'Any' }, { value: 'allowed', label: 'Allowed' }, { value: 'blocked', label: 'Blocked' }, { value: 'error', label: 'Error' }]} />
        <Select label="Reason" name="reason" defaultValue={sp.reason ?? ''} options={[{ value: '', label: 'Any' }, ...[...BLOCK_REASONS, ...ERROR_REASONS, 'upstream_status' as never].map((r) => ({ value: r, label: r }))]} />
        <Select label="Time" name="range" defaultValue={range} options={(Object.keys(RANGES) as RangeKey[]).map((r) => ({ value: r, label: `Last ${r}` }))} />
        <Input label="Request id contains" name="q" defaultValue={sp.q ?? ''} className="mono" />
        <div className="flex items-end gap-2"><Button type="submit">Apply</Button><Link href={`${base}/logs`} className="inline-flex h-10 items-center px-3 text-sm text-ink-2 underline underline-offset-2">Clear</Link></div>
      </form>
      {error && <p role="alert" className="mb-4 rounded-md border border-deny/40 bg-deny-soft px-3 py-2 text-sm text-deny">{error}</p>}
      {result.data.length === 0 && !error ? <EmptyState title="No requests match">Widen the time range or clear a filter. Requests appear here within a few seconds of reaching the gateway.</EmptyState> : (
        <Table>
          <THead><Th>Time (UTC)</Th><Th>Client</Th><Th>Request</Th><Th>Status</Th><Th>Decision</Th><Th>Latency</Th></THead>
          <tbody>{result.data.map((l) => (
            <Tr key={l.id}>
              <Td label="Time" className="whitespace-nowrap text-ink-2">{formatTs(l.ts)}</Td>
              <Td label="Client">{l.clientName ?? <span className="text-muted">none</span>}</Td>
              <Td label="Request"><Link href={`${base}/logs/${l.id}`} className="hover:underline"><Mono>{l.method} {l.pathTemplate}</Mono></Link></Td>
              <Td label="Status"><StatusCode status={l.status} /></Td>
              <Td label="Decision"><ReasonBadge decision={l.decision} reason={l.reason} /></Td>
              <Td label="Latency" className="tabular-nums">{l.latencyMs} ms</Td>
            </Tr>))}</tbody>
        </Table>
      )}
      {result.nextCursor && <p className="mt-4"><Link href={keep({ cursor: result.nextCursor })} className="text-sm underline underline-offset-2">Older records</Link></p>}
    </>
  )
}
