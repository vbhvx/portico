import Link from 'next/link'
import { RangePicker, parseRange } from '@/components/app/range-picker'
import { RequestChart } from '@/components/ui/charts'
import { PageHeader, Stat, StatusPill, Surface } from '@/components/ui/misc'
import { buttonClass } from '@/components/ui/button'
import { Table, Td, Th, THead, Tr } from '@/components/ui/table'
import { requireEnv } from '@/lib/server/session'
import { formatNumber, timeAgo } from '@/lib/utils'
import { launchChecklist } from '@/modules/onboarding'
import { listAudit } from '@/modules/audit'
import { topConsumers, trafficSeries, trafficSummary } from '@/modules/analytics'
import { can } from '@/modules/workspaces/rbac'

export const metadata = { title: 'Dashboard' }
export const dynamic = 'force-dynamic'

export default async function Dashboard({ params, searchParams }: { params: Promise<{ ws: string; env: string }>; searchParams: Promise<{ range?: string }> }) {
  const { ws, env } = await params
  const range = parseRange((await searchParams).range)
  const { ctx, user } = await requireEnv(ws, env)
  const base = `/app/w/${ws}/e/${env}`
  const [sum, series, top, checklist, audit] = await Promise.all([
    trafficSummary(ctx.env.id, range), trafficSeries(ctx.env.id, range), topConsumers(ctx.env.id, range, 5),
    launchChecklist(user, ctx.workspace, env), can(ctx.role, 'audit.read') ? listAudit(ctx.workspace.id, { limit: 5 }) : Promise.resolve([]),
  ])
  const done = checklist.filter((c) => c.done).length
  const empty = sum.total === 0
  return (
    <>
      <PageHeader title="Dashboard" sub={`Traffic through ${ctx.env.name} in the last ${range}.`}>
        <RangePicker base={`${base}/dashboard`} current={range} />
        <Link href={`${base}/test`} className={buttonClass('primary')}>Send a test request</Link>
      </PageHeader>

      {done < checklist.length && (
        <Surface className="mb-6 p-4" aria-label="Get started">
          <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-medium">Get started: {done} of {checklist.length} done</h2><Link href="/onboarding/checklist" className="text-sm underline underline-offset-2">Open the checklist</Link></div>
          <ul className="mt-3 grid gap-x-8 gap-y-2 sm:grid-cols-2">
            {checklist.map((c) => (
              <li key={c.key} className="flex items-center justify-between gap-3 text-sm">
                <span className={c.done ? 'text-ink-2 line-through decoration-line-strong' : ''}>{c.title}</span>
                {c.done ? <StatusPill tone="ok">Done</StatusPill> : <Link href={c.href} className="text-sm font-medium underline underline-offset-2">Do it</Link>}
              </li>
            ))}
          </ul>
        </Surface>
      )}

      <section aria-label="Key figures" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Requests per second" value={sum.rps >= 10 ? sum.rps.toFixed(0) : sum.rps.toFixed(2)} sub={`${formatNumber(sum.total)} requests in ${range}`} />
        <Stat label="Error rate" value={`${(sum.errorRate * 100).toFixed(1)}%`} sub={`${sum.errors} gateway or upstream errors`} tone={sum.errorRate > 0.05 ? 'warn' : undefined} />
        <Stat label="Blocked" value={formatNumber(sum.blocked)} sub={sum.total ? `${((sum.blocked / sum.total) * 100).toFixed(1)}% of requests` : 'Nothing yet'} tone={sum.blocked > 0 ? 'deny' : undefined} />
        <Stat label="Latency p50 / p95 / p99" value={<span className="text-xl">{sum.p50} / {sum.p95} / {sum.p99} <span className="text-sm font-normal text-ink-2">ms</span></span>} sub="Including upstream time" />
      </section>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1.6fr_1fr]">
        <Surface className="p-4">
          <h2 className="mb-3 font-medium">Requests over time</h2>
          {empty ? <p className="py-10 text-center text-sm text-ink-2">No requests in this window. Send one from <Link href={`${base}/test`} className="underline">Test request</Link> and it appears here within a minute.</p> : <RequestChart points={series} />}
        </Surface>
        <Surface className="p-4">
          <h2 className="mb-3 font-medium">Why requests were blocked</h2>
          {sum.reasons.length === 0 ? <p className="text-sm text-ink-2">No blocked requests in this window.</p> : (
            <ul className="space-y-2 text-sm">{sum.reasons.map((r) => <li key={r.reason} className="flex items-center justify-between"><Link href={`${base}/logs?reason=${r.reason}`} className="mono underline-offset-2 hover:underline">{r.reason}</Link><span className="tabular-nums">{r.count}</span></li>)}</ul>
          )}
          <Link href={`${base}/governance`} className="mt-3 inline-block text-sm underline underline-offset-2">What each reason means</Link>
        </Surface>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <section aria-labelledby="top">
          <h2 id="top" className="mb-2 font-medium">Top consumers</h2>
          {top.length === 0 ? <Surface className="p-4 text-sm text-ink-2">No client traffic yet.</Surface> : (
            <Table><THead><Th>Client</Th><Th>Requests</Th><Th>Blocked</Th><Th>p95</Th></THead>
              <tbody>{top.map((c) => <Tr key={c.id}><Td label="Client"><Link href={`${base}/clients/${c.id}`} className="font-medium underline-offset-2 hover:underline">{c.name}</Link></Td><Td label="Requests" className="tabular-nums">{c.total}</Td><Td label="Blocked" className="tabular-nums">{c.blocked}</Td><Td label="p95" className="tabular-nums">{c.p95} ms</Td></Tr>)}</tbody></Table>
          )}
        </section>
        <section aria-labelledby="recent">
          <h2 id="recent" className="mb-2 font-medium">Recent changes</h2>
          {audit.length === 0 ? <Surface className="p-4 text-sm text-ink-2">{can(ctx.role, 'audit.read') ? 'No changes yet.' : 'Your role cannot read the audit log.'}</Surface> : (
            <Surface className="divide-y divide-line">
              {audit.map((a) => <div key={a.id} className="flex items-baseline justify-between gap-3 px-4 py-2.5 text-sm"><span><span className="mono text-ink-2">{a.action}</span> <span className="text-ink-2">by {a.actor ?? 'system'}</span></span><span className="shrink-0 text-xs text-muted">{timeAgo(a.createdAt)}</span></div>)}
              <Link href={`/app/w/${ws}/audit`} className="block px-4 py-2.5 text-sm underline underline-offset-2">Open the audit log</Link>
            </Surface>
          )}
        </section>
      </div>
    </>
  )
}
