import Link from 'next/link'
import { EndCta } from '@/components/marketing/chrome'
import { LinkButton } from '@/components/ui/button'
import { PLANS } from '@/lib/plans'
import { money } from '@/lib/utils'

export const metadata = { title: 'Pricing', description: 'A free plan and two paid plans that differ by usage limits. Billing is simulated.' }

const FAQ = [
  ['Is any money charged?', 'No. Billing in this product is a simulation: plans, cards and invoices are records, and nothing is sent to a payment provider.'],
  ['What happens at the monthly request limit?', 'Requests over the plan allowance are refused with 429 and the code quota_exceeded until the next UTC month, or until you upgrade. You get an alert at 80% and 100%.'],
  ['Can I downgrade?', 'Yes, at the end of the billing period, as long as your routes and clients fit the smaller plan.'],
  ['What counts as a client?', 'A client is one caller identity, such as a mobile app or a partner. It can have several keys.'],
]

export default function Pricing() {
  return (
    <>
      <section className="mx-auto max-w-6xl px-4 pb-6 pt-14 sm:px-6">
        <h1 className="max-w-3xl text-4xl font-semibold tracking-tight sm:text-5xl">Pay for more routes and traffic, not for features.</h1>
        <p className="mt-4 max-w-2xl text-lg text-ink-2">Every plan has the same gateway: keys, tokens, scopes, limits, quotas, logs and audit. Plans differ only by how much of it you can use.</p>
      </section>
      <section aria-label="Plans" className="mx-auto max-w-6xl px-4 pb-16 sm:px-6">
        <div className="overflow-x-auto rounded-xl border border-line bg-surface">
          <table className="w-full min-w-[40rem] text-left text-sm">
            <caption className="sr-only">Plan comparison</caption>
            <thead>
              <tr className="border-b border-line align-bottom">
                <th scope="col" className="w-1/4 px-5 py-5 font-normal text-ink-2">Plan</th>
                {PLANS.map((p) => (
                  <th key={p.id} scope="col" className="px-5 py-5 align-top">
                    <p className="text-lg font-semibold">{p.name}</p>
                    <p className="mt-1 text-2xl font-semibold tabular-nums">{p.priceCents === 0 ? 'Free' : money(p.priceCents)}{p.priceCents > 0 && <span className="text-sm font-normal text-ink-2"> a month</span>}</p>
                    <p className="mt-1 text-xs font-normal text-ink-2">{p.tagline}</p>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="[&_td]:px-5 [&_td]:py-3 [&_th]:px-5 [&_th]:py-3 [&_tr]:border-b [&_tr]:border-line">
              {([
                ['Routes', (p: (typeof PLANS)[number]) => p.limits.max_routes],
                ['Clients', (p: (typeof PLANS)[number]) => p.limits.max_clients.toLocaleString('en-US')],
                ['Requests a month', (p: (typeof PLANS)[number]) => p.limits.monthly_requests.toLocaleString('en-US')],
                ['Log retention', (p: (typeof PLANS)[number]) => `${p.limits.log_retention_days} days`],
                ['Rate limit ceiling per client', (p: (typeof PLANS)[number]) => `${p.limits.rate_per_minute.toLocaleString('en-US')} a minute`],
              ] as const).map(([label, f]) => (
                <tr key={label}><th scope="row" className="font-normal text-ink-2">{label}</th>{PLANS.map((p) => <td key={p.id} className="tabular-nums">{f(p)}</td>)}</tr>
              ))}
              <tr><th scope="row" className="font-normal text-ink-2">Environments and members</th>{PLANS.map((p) => <td key={p.id}>Production and staging, four roles</td>)}</tr>
              <tr className="!border-0"><th scope="row" />{PLANS.map((p) => <td key={p.id}><LinkButton href={`/signup?plan=${p.id}`} variant={p.id === 'team' ? 'primary' : 'secondary'}>{p.priceCents === 0 ? 'Start free' : `Sign up for ${p.name}`}</LinkButton></td>)}</tr>
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-sm text-muted">Plan buttons take you to sign-up with the plan chosen. Billing is simulated: no card is charged.</p>
      </section>
      <section aria-labelledby="faq" className="border-t border-line bg-surface">
        <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6">
          <h2 id="faq" className="text-2xl font-semibold tracking-tight">Questions</h2>
          <dl className="mt-6 space-y-6">
            {FAQ.map(([q, a]) => <div key={q}><dt className="font-medium">{q}</dt><dd className="mt-1 text-ink-2">{a}</dd></div>)}
          </dl>
          <p className="mt-8 text-sm text-ink-2">More detail on limits in <Link href="/docs/rate-limits-and-quotas" className="underline underline-offset-2">Rate limits and quotas</Link>.</p>
        </div>
      </section>
      <EndCta />
    </>
  )
}
