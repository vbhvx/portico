import Link from 'next/link'
import { DangerAction } from '@/components/app/danger'
import { ActionForm, Input, SubmitButton } from '@/components/ui/form'
import { EmptyState, PageHeader, StatusPill, Surface } from '@/components/ui/misc'
import { Table, Td, Th, THead, Tr } from '@/components/ui/table'
import { billingWorkspace } from '@/lib/server/billing-ws'
import { formatTs, money } from '@/lib/utils'
import { getSubscription, listCards, listInvoices } from '@/modules/billing'
import { addCardAction, defaultCardAction, removeCardAction } from './actions'

export const metadata = { title: 'Billing' }
export const dynamic = 'force-dynamic'

export default async function Billing({ searchParams }: { searchParams: Promise<{ ws?: string }> }) {
  const { ws } = await searchParams
  const { chosen, owned, others } = await billingWorkspace('/app/account/billing', ws)
  if (!chosen) return (
    <>
      <PageHeader title="Billing" />
      <EmptyState title="Billing belongs to workspace owners">{others.length ? `You are not an owner of any workspace. Ask the owner of ${others[0]!.name} about billing.` : 'Create a workspace first.'}</EmptyState>
    </>
  )
  const [sub, cards, invoices] = await Promise.all([getSubscription(chosen.id), listCards(chosen.id), listInvoices(chosen.id)])
  const year = new Date().getUTCFullYear()
  return (
    <>
      <PageHeader title="Billing" sub={<>Simulated: no money moves and no card is charged. Workspace <strong>{chosen.name}</strong>.</>}>
        {owned.length > 1 && <form method="get" className="flex gap-2"><select name="ws" defaultValue={chosen.slug} aria-label="Workspace" className="h-10 rounded-md border border-line-strong bg-surface px-3 text-sm">{owned.map((w) => <option key={w.id} value={w.slug}>{w.name}</option>)}</select><button className="h-10 rounded-md border border-line-strong bg-surface px-4 text-sm font-medium">Switch</button></form>}
      </PageHeader>
      <Surface className="mb-6 flex flex-wrap items-center justify-between gap-3 p-5">
        <div><p className="text-sm text-ink-2">Current plan</p><p className="text-xl font-semibold">{sub.plan.name} <span className="text-base font-normal text-ink-2">{money(sub.plan.priceCents)} a month</span></p><p className="text-sm text-ink-2">Renews {formatTs(sub.periodEnd).split(',')[0]}{sub.status === 'canceling' && ', then moves to Free'}</p></div>
        <Link href={`/app/account/subscription?ws=${chosen.slug}`} className="text-sm font-medium underline underline-offset-2">Change plan</Link>
      </Surface>
      <div className="grid gap-6 lg:grid-cols-2">
        <section aria-labelledby="cards">
          <h2 id="cards" className="mb-2 font-medium">Payment cards</h2>
          {cards.length === 0 ? <Surface className="p-4 text-sm text-ink-2">No card. Paid plans need one.</Surface> : (
            <Surface className="divide-y divide-line">{cards.map((c) => (
              <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                <span><strong>{c.brand}</strong> ending {c.last4} <span className="text-ink-2">expires {String(c.expMonth).padStart(2, '0')}/{c.expYear}</span> {c.isDefault && <StatusPill tone="ok">default</StatusPill>}</span>
                <span className="flex items-center gap-2">
                  {!c.isDefault && <ActionForm action={defaultCardAction} className="space-y-0"><input type="hidden" name="ws" value={chosen.slug} /><input type="hidden" name="id" value={c.id} /><SubmitButton variant="ghost" size="sm">Make default</SubmitButton></ActionForm>}
                  <DangerAction action={removeCardAction} label="Remove" title="Remove this card" description="Paid plans need a card on file." fields={{ ws: chosen.slug, id: c.id }} />
                </span>
              </div>))}</Surface>
          )}
          <Surface className="mt-4 p-5">
            <h3 className="mb-3 font-medium">Add a test card</h3>
            <ActionForm action={addCardAction} resetOnSuccess>
              <input type="hidden" name="ws" value={chosen.slug} />
              <Input label="Card number" name="number" inputMode="numeric" autoComplete="off" placeholder="4242 4242 4242 4242" hint="Any Luhn-valid test number. It is checked, then discarded except the last four digits." required className="mono" />
              <div className="grid grid-cols-2 gap-4"><Input label="Month" name="month" type="number" min={1} max={12} defaultValue={12} required /><Input label="Year" name="year" type="number" min={year} defaultValue={year + 2} required /></div>
              <SubmitButton variant="secondary">Add card</SubmitButton>
            </ActionForm>
          </Surface>
        </section>
        <section aria-labelledby="inv">
          <h2 id="inv" className="mb-2 font-medium">Invoices</h2>
          {invoices.length === 0 ? <Surface className="p-4 text-sm text-ink-2">No invoices. Free workspaces are never invoiced.</Surface> : (
            <Table><THead><Th>Number</Th><Th>Period</Th><Th>Amount</Th><Th>Status</Th></THead>
              <tbody>{invoices.map((i) => <Tr key={i.id}><Td label="Number" className="mono">{i.number}</Td><Td label="Period" className="text-ink-2">{formatTs(i.periodStart).split(',')[0]}</Td><Td label="Amount" className="tabular-nums">{money(i.amountCents)}</Td><Td label="Status"><StatusPill tone="ok">{i.status} (simulated)</StatusPill></Td></Tr>)}</tbody></Table>
          )}
        </section>
      </div>
    </>
  )
}
