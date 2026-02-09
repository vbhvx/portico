import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Dl, Mono, PageHeader, ReasonBadge, StatusCode, Surface } from '@/components/ui/misc'
import { REASON_HELP } from '@/core/contract'
import { isDomainError } from '@/lib/errors'
import { requireEnv } from '@/lib/server/session'
import { formatBytes, formatTs } from '@/lib/utils'
import { getLog } from '@/modules/analytics'

export const metadata = { title: 'Log record' }
export const dynamic = 'force-dynamic'

export default async function LogRecord({ params }: { params: Promise<{ ws: string; env: string; id: string }> }) {
  const { ws, env, id } = await params
  const { ctx } = await requireEnv(ws, env, 'logs.read', 'logs')
  const l = await getLog(ctx.env.id, id).catch((e) => { if (isDomainError(e)) notFound(); throw e })
  const base = `/app/w/${ws}/e/${env}`
  const help = l.reason ? REASON_HELP[l.reason] : null
  const fix = l.reason === 'scope_missing' && l.clientId ? { href: `${base}/clients/${l.clientId}`, text: 'Edit the client scopes' }
    : (l.reason === 'rate_limited' || l.reason === 'quota_exceeded') ? { href: `${base}/limits`, text: 'Review limits and quotas' }
    : l.reason === 'client_suspended' && l.clientId ? { href: `${base}/clients/${l.clientId}`, text: 'Open the client' }
    : l.reason?.startsWith('credential') && l.clientId ? { href: `${base}/clients/${l.clientId}`, text: 'Check the client keys' } : null
  return (
    <>
      <p className="mb-2 text-sm"><Link href={`${base}/logs`} className="text-ink-2 underline underline-offset-2">Logs</Link> / record</p>
      <PageHeader title={`${l.method} ${l.pathTemplate}`} sub={<span className="flex items-center gap-3"><StatusCode status={l.status} /><ReasonBadge decision={l.decision} reason={l.reason} /></span>} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Surface className="p-5">
          <Dl items={[
            ['Time (UTC)', formatTs(l.ts)], ['Request id', <Mono key="r">{l.requestId}</Mono>],
            ['Client', l.clientId ? <Link key="c" href={`${base}/clients/${l.clientId}`} className="underline underline-offset-2">{l.clientName ?? l.clientId}</Link> : 'none'],
            ['Route', l.routeId ? <Link key="rt" href={`${base}/routes/${l.routeId}`} className="underline underline-offset-2">{l.routeName ?? l.routeId}</Link> : 'no route matched'],
            ['Total latency', `${l.latencyMs} ms`], ['Upstream time', l.upstreamMs == null ? 'not reached' : `${l.upstreamMs} ms`],
            ['Bytes in / out', `${formatBytes(l.bytesIn)} / ${formatBytes(l.bytesOut)}`],
          ]} />
        </Surface>
        <Surface className="p-5">
          <h2 className="font-medium">Why</h2>
          {l.decision === 'allowed' ? <p className="mt-2 text-sm text-ink-2">The request passed every check and the upstream answered.</p> : (
            <>
              <p className="mt-2 text-sm text-ink-2">{help ?? 'The gateway or upstream failed to complete the request.'}</p>
              {l.detail && <pre className="mono mt-3 overflow-x-auto rounded-md bg-surface-2 p-3 text-xs">{JSON.stringify(l.detail, null, 2)}</pre>}
              {fix && <Link href={fix.href} className="mt-3 inline-block text-sm font-medium underline underline-offset-2">{fix.text}</Link>}
              <p className="mt-3 text-sm"><Link href="/docs/errors" className="underline underline-offset-2">Error contract</Link></p>
            </>
          )}
        </Surface>
      </div>
    </>
  )
}
