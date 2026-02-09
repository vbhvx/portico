import Link from 'next/link'
import { notFound } from 'next/navigation'
import { isProd } from '@/lib/env'
import { listDevMail } from '@/modules/mail'
import { getAuth } from '@/lib/server/session'
import { formatTs } from '@/lib/utils'

export const metadata = { title: 'Development outbox', robots: { index: false } }
export const dynamic = 'force-dynamic'

/** Everything the app would have emailed. Shows only the signed-in person's mail in production-like mode; open in development. */
export default async function DevMail({ searchParams }: { searchParams: Promise<{ to?: string }> }) {
  const auth = await getAuth()
  if (isProd() && !auth) notFound()
  const { to } = await searchParams
  const rows = await listDevMail(50, isProd() ? auth!.user.email : to)
  return (
    <main id="main" className="mx-auto max-w-3xl px-4 py-10">
      <h1 className="text-2xl font-semibold tracking-tight">Development outbox</h1>
      <p className="mt-1 text-sm text-ink-2">Portico sends no real email. Messages land here so every email flow can be tried. {to && <>Filtered to {to}. <Link href="/dev/mail" className="underline">Show all</Link></>}</p>
      <ul className="mt-6 space-y-4">
        {rows.length === 0 && <li className="text-ink-2">Nothing yet.</li>}
        {rows.map((m) => (
          <li key={m.id} className="rounded-lg border border-line bg-surface p-4">
            <p className="text-xs text-muted">{formatTs(m.createdAt)} · to {m.to}</p>
            <p className="mt-1 font-medium">{m.subject}</p>
            <pre className="mt-2 whitespace-pre-wrap text-sm text-ink-2">{m.body}</pre>
            {m.link && <a href={m.link} className="mt-2 inline-block break-all text-sm underline underline-offset-2">{m.link}</a>}
          </li>
        ))}
      </ul>
    </main>
  )
}
