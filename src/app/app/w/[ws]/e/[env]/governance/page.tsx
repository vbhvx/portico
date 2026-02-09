import Link from 'next/link'
import { PageHeader, Mono, Surface } from '@/components/ui/misc'
import { Table, Td, Th, THead, Tr } from '@/components/ui/table'
import { BLOCK_REASONS, GATEWAY_ERRORS, REASON_HELP } from '@/core/contract'
import { requireEnv } from '@/lib/server/session'
import { RANGES, trafficSummary } from '@/modules/analytics'
import { listRatePolicies, listQuotas } from '@/modules/config/policies'
import { getSubscription } from '@/modules/billing'
import { ROLES, can, type Action } from '@/modules/workspaces/rbac'

export const metadata = { title: 'Governance' }
export const dynamic = 'force-dynamic'

const MATRIX: [string, Action][] = [['Read routes, clients and logs', 'logs.read'], ['Change routes and upstreams', 'routes.write'], ['Create clients and keys', 'clients.write'], ['Change limits and quotas', 'limits.write'], ['Read the audit log', 'audit.read'], ['Manage members', 'members.manage'], ['Billing and subscription', 'billing.manage'], ['Delete the workspace', 'workspace.delete']]

export default async function Governance({ params }: { params: Promise<{ ws: string; env: string }> }) {
  const { ws, env } = await params
  const { ctx } = await requireEnv(ws, env, 'config.read', 'governance')
  const [sum, rate, quotas, sub] = await Promise.all([trafficSummary(ctx.env.id, '24h'), listRatePolicies(ctx.env.id), listQuotas(ctx.env.id), getSubscription(ctx.workspace.id)])
  const base = `/app/w/${ws}/e/${env}`
  const counts = Object.fromEntries(sum.reasons.map((r) => [r.reason, r.count]))
  void RANGES
  return (
    <>
      <PageHeader title="Governance" sub="Why requests are blocked, which policies are in force, and who may change them." />
      <section aria-labelledby="reasons" className="mb-10">
        <h2 id="reasons" className="mb-2 font-medium">Blocked-request reasons, last 24 hours</h2>
        <Table><THead><Th>Reason</Th><Th>Status</Th><Th>Count</Th><Th>What it means</Th></THead>
          <tbody>{BLOCK_REASONS.map((r) => <Tr key={r}><Td label="Reason"><Link href={`${base}/logs?reason=${r}`} className="hover:underline"><Mono>{r}</Mono></Link></Td><Td label="Status" className="tabular-nums">{GATEWAY_ERRORS[r].status}</Td><Td label="Count" className="tabular-nums">{counts[r] ?? 0}</Td><Td label="Meaning" className="text-ink-2">{REASON_HELP[r]}</Td></Tr>)}</tbody></Table>
      </section>
      <section aria-labelledby="policies" className="mb-10">
        <h2 id="policies" className="mb-2 font-medium">Policies in force</h2>
        <Surface className="divide-y divide-line text-sm">
          <p className="px-4 py-3">Plan <strong>{sub.plan.name}</strong>: {sub.plan.limits.monthly_requests.toLocaleString('en-US')} requests a month, up to {sub.plan.limits.rate_per_minute.toLocaleString('en-US')} per minute per standard client, {sub.plan.limits.log_retention_days}-day log retention.</p>
          <p className="px-4 py-3">{rate.length} rate limit{rate.length === 1 ? '' : 's'} and {quotas.length} quota{quotas.length === 1 ? '' : 's'} set in this environment. <Link href={`${base}/limits`} className="underline underline-offset-2">Open limits</Link></p>
          <p className="px-4 py-3">Keys are stored as keyed hashes and shown once. Upstream addresses are checked against private and metadata ranges. Every configuration change is audited. <Link href={`/app/w/${ws}/audit`} className="underline underline-offset-2">Open the audit log</Link></p>
        </Surface>
      </section>
      <section aria-labelledby="roles">
        <h2 id="roles" className="mb-2 font-medium">Who can do what ({ctx.env.name})</h2>
        <Table><THead><Th>Action</Th>{ROLES.map((r) => <Th key={r}>{r}</Th>)}</THead>
          <tbody>{MATRIX.map(([label, a]) => <Tr key={a}><Td label="Action">{label}</Td>{ROLES.map((r) => <Td key={r} label={r}>{can(r, a, ctx.env.kind) ? <span className="text-ok">Yes</span> : <span className="text-muted">No</span>}</Td>)}</Tr>)}</tbody></Table>
        <p className="mt-2 text-xs text-muted">Developers can change staging only. Your role: {ctx.role}.</p>
      </section>
    </>
  )
}
