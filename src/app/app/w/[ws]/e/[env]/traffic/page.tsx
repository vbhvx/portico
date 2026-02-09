import Link from 'next/link'
import { RangePicker, parseRange } from '@/components/app/range-picker'
import { RequestChart } from '@/components/ui/charts'
import { PageHeader, Stat, Surface } from '@/components/ui/misc'
import { Table, Td, Th, THead, Tr } from '@/components/ui/table'
import { requireEnv } from '@/lib/server/session'
import { formatBytes, formatNumber } from '@/lib/utils'
import { topConsumers, trafficByRoute, trafficSeries, trafficSummary } from '@/modules/analytics'

export const metadata = { title: 'Traffic' }
export const dynamic = 'force-dynamic'

export default async function Traffic({ params, searchParams }: { params: Promise<{ ws: string; env: string }>; searchParams: Promise<{ range?: string }> }) {
  const { ws, env } = await params
  const range = parseRange((await searchParams).range)
  const { ctx } = await requireEnv(ws, env, 'traffic.read', 'traffic')
  const [sum, series, routes, clients] = await Promise.all([trafficSummary(ctx.env.id, range), trafficSeries(ctx.env.id, range, 48), trafficByRoute(ctx.env.id, range), topConsumers(ctx.env.id, range, 15)])
  const base = `/app/w/${ws}/e/${env}`
  return (
    <>
      <PageHeader title="Traffic" sub="Throughput, latency and errors, by route and by client."><RangePicker base={`${base}/traffic`} current={range} /></PageHeader>
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Requests" value={formatNumber(sum.total)} sub={`${sum.rps.toFixed(2)} per second`} />
        <Stat label="Error rate" value={`${(sum.errorRate * 100).toFixed(1)}%`} sub={`${sum.errors} errors`} />
        <Stat label="Latency p50 / p95 / p99" value={<span className="text-xl">{sum.p50} / {sum.p95} / {sum.p99} ms</span>} />
        <Stat label="Data out" value={formatBytes(sum.bytesOut)} sub="From Content-Length headers" />
      </section>
      <Surface className="mt-6 p-4"><h2 className="mb-3 font-medium">Requests over time</h2>{sum.total === 0 ? <p className="py-8 text-center text-sm text-ink-2">No traffic in this window.</p> : <RequestChart points={series} height={180} />}</Surface>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <section aria-labelledby="byroute"><h2 id="byroute" className="mb-2 font-medium">By route</h2>
          {routes.length === 0 ? <Surface className="p-4 text-sm text-ink-2">No routed traffic.</Surface> : <Table><THead><Th>Route</Th><Th>Requests</Th><Th>Error rate</Th><Th>p95</Th></THead><tbody>{routes.map((r) => <Tr key={r.id}><Td label="Route"><Link href={`${base}/routes/${r.id}`} className="hover:underline">{r.name}</Link></Td><Td label="Requests" className="tabular-nums">{r.total}</Td><Td label="Error rate" className="tabular-nums">{(r.errorRate * 100).toFixed(1)}%</Td><Td label="p95" className="tabular-nums">{r.p95} ms</Td></Tr>)}</tbody></Table>}
        </section>
        <section aria-labelledby="byclient"><h2 id="byclient" className="mb-2 font-medium">Top consumers</h2>
          {clients.length === 0 ? <Surface className="p-4 text-sm text-ink-2">No client traffic.</Surface> : <Table><THead><Th>Client</Th><Th>Requests</Th><Th>Blocked</Th><Th><span className="sr-only">Action</span></Th></THead><tbody>{clients.map((c) => <Tr key={c.id}><Td label="Client"><Link href={`${base}/clients/${c.id}`} className="hover:underline">{c.name}</Link></Td><Td label="Requests" className="tabular-nums">{c.total}</Td><Td label="Blocked" className="tabular-nums">{c.blocked}</Td><Td className="text-right"><Link href={`${base}/limits`} className="text-sm underline underline-offset-2">Add a limit</Link></Td></Tr>)}</tbody></Table>}
        </section>
      </div>
    </>
  )
}
