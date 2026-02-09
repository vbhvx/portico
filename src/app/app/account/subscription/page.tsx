import { ActionForm, SubmitButton } from '@/components/ui/form'
import { EmptyState, Meter, PageHeader, StatusPill, Surface } from '@/components/ui/misc'
import { billingWorkspace } from '@/lib/server/billing-ws'
import { formatTs, money } from '@/lib/utils'
import { PLANS } from '@/lib/plans'
import { monthlyUsage } from '@/modules/analytics'
import { getSubscription } from '@/modules/billing'
import { cancelAction, changePlanAction, resumeAction } from './actions'

export const metadata = { title: 'Subscription' }
export const dynamic = 'force-dynamic'

export default async function Subscription({ searchParams }: { searchParams: Promise<{ ws?: string }> }) {
  const { ws } = await searchParams
  const { chosen } = await billingWorkspace('/app/account/subscription', ws)
  if (!chosen) return <><PageHeader title="Subscription" /><EmptyState title="Only owners manage the subscription">Ask the workspace owner to change the plan.</EmptyState></>
  const [sub, used] = await Promise.all([getSubscription(chosen.id), monthlyUsage(chosen.id)])
  const cap = sub.plan.limits.monthly_requests
  return (
    <>
      <PageHeader title="Subscription" sub={<>Simulated billing for <strong>{chosen.name}</strong>. Upgrades apply now; downgrades and cancellation apply at the end of the period.</>} />
      <Surface className="mb-6 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-lg font-semibold">{sub.plan.name}</p><span className="text-sm text-ink-2">Period ends {formatTs(sub.periodEnd).split(',')[0]}</span></div>
        {sub.status === 'canceling' && <p className="mt-2 text-sm"><StatusPill tone="warn">Cancels at period end</StatusPill> The workspace moves to Free then.</p>}
        {sub.pendingPlan && sub.status !== 'canceling' && <p className="mt-2 text-sm"><StatusPill tone="warn">Scheduled</StatusPill> Moves to {sub.pendingPlan.name} at period end.</p>}
        <dl className="mt-4 grid gap-4 sm:grid-cols-3 text-sm">
          <div><dt className="text-ink-2">Routes</dt><dd className="mt-1 tabular-nums">{sub.usage.routes} of {sub.plan.limits.max_routes}</dd><Meter value={sub.usage.routes} max={sub.plan.limits.max_routes} label="Routes used" /></div>
          <div><dt className="text-ink-2">Clients</dt><dd className="mt-1 tabular-nums">{sub.usage.clients} of {sub.plan.limits.max_clients}</dd><Meter value={sub.usage.clients} max={sub.plan.limits.max_clients} label="Clients used" /></div>
          <div><dt className="text-ink-2">Requests this month</dt><dd className="mt-1 tabular-nums">{used.toLocaleString('en-US')} of {cap.toLocaleString('en-US')}</dd><Meter value={used} max={cap} label="Requests used" /></div>
        </dl>
        <div className="mt-5 flex gap-2">
          {sub.status === 'canceling' || sub.pendingPlan ? <ActionForm action={resumeAction} className="space-y-0"><input type="hidden" name="ws" value={chosen.slug} /><SubmitButton variant="secondary">Keep my plan</SubmitButton></ActionForm> : sub.plan.id !== 'free' ? <ActionForm action={cancelAction} className="space-y-0"><input type="hidden" name="ws" value={chosen.slug} /><SubmitButton variant="secondary">Cancel at period end</SubmitButton></ActionForm> : null}
        </div>
      </Surface>
      <div className="grid gap-4 md:grid-cols-3">
        {PLANS.map((p) => (
          <Surface key={p.id} className="p-5">
            <p className="font-medium">{p.name}</p><p className="mt-1 text-2xl font-semibold tabular-nums">{money(p.priceCents)}<span className="text-sm font-normal text-ink-2"> a month</span></p>
            <ul className="mt-3 space-y-1 text-sm text-ink-2"><li>{p.limits.max_routes} routes, {p.limits.max_clients.toLocaleString('en-US')} clients</li><li>{p.limits.monthly_requests.toLocaleString('en-US')} requests a month</li><li>{p.limits.log_retention_days}-day logs</li></ul>
            {p.id === sub.plan.id ? <p className="mt-4"><StatusPill tone="ok">Current plan</StatusPill></p> : (
              <ActionForm action={changePlanAction} className="mt-4"><input type="hidden" name="ws" value={chosen.slug} /><input type="hidden" name="plan" value={p.id} /><SubmitButton variant={p.priceCents > sub.plan.priceCents ? 'primary' : 'secondary'}>{p.priceCents > sub.plan.priceCents ? `Upgrade to ${p.name}` : `Downgrade to ${p.name}`}</SubmitButton></ActionForm>
            )}
          </Surface>
        ))}
      </div>
    </>
  )
}
