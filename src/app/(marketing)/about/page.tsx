import { EndCta } from '@/components/marketing/chrome'

export const metadata = { title: 'About', description: 'What Portico is, and the rules it follows.' }

const PRINCIPLES = [
  ['Say why.', 'A refusal without a reason costs two teams an afternoon. Every blocked request carries a machine-readable code, and the log shows the rule that fired.'],
  ['Decide from memory.', 'The gateway holds a signed copy of your config and decides before it touches any upstream. If the console goes down, traffic keeps flowing on the last good version.'],
  ['Show a secret once.', 'Keys are hashed on arrival. Nobody, including us, can read one back later. Rotate with an overlap, revoke when needed.'],
  ['Lowest limit wins.', 'Plan, client and route limits all apply. You can tighten one caller without loosening another.'],
  ['Write every change down.', 'Configuration edits, key events and role changes go in the audit log in the same transaction as the change itself.'],
  ['Keep the boundary small.', 'Portico routes JSON over HTTP. It does not transform bodies, cache responses or proxy WebSockets, and the docs say so.'],
]

export default function About() {
  return (
    <>
      <section className="mx-auto max-w-3xl px-4 pb-10 pt-14 sm:px-6">
        <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">A small gateway that explains itself.</h1>
        <p className="mt-5 text-lg text-ink-2">Portico sits between your clients and your services. It authenticates API keys and tokens, checks permissions, enforces limits and quotas, routes the request, and keeps a record of every decision.</p>
        <p className="mt-4 text-ink-2">Teams that run several services tend to rewrite the same key checks, throttles and request logs in each one, and the copies drift. Portico keeps that work in one place, with one console and one log to read when something is refused.</p>
      </section>
      <section aria-labelledby="principles" className="mx-auto max-w-3xl px-4 pb-16 sm:px-6">
        <h2 id="principles" className="text-2xl font-semibold tracking-tight">Principles</h2>
        <dl className="mt-6 divide-y divide-line border-y border-line">
          {PRINCIPLES.map(([t, d]) => <div key={t} className="grid gap-1 py-5 sm:grid-cols-[13rem_1fr] sm:gap-6"><dt className="font-medium">{t}</dt><dd className="text-ink-2">{d}</dd></div>)}
        </dl>
      </section>
      <section aria-labelledby="honest" className="border-t border-line bg-surface">
        <div className="mx-auto max-w-3xl px-4 py-14 sm:px-6">
          <h2 id="honest" className="text-2xl font-semibold tracking-tight">What this build is</h2>
          <p className="mt-3 text-ink-2">This is a working reference implementation. Billing is simulated, email goes to a development outbox, and rate counters live inside one gateway process. The documentation lists the gaps rather than hiding them.</p>
        </div>
      </section>
      <EndCta />
    </>
  )
}
