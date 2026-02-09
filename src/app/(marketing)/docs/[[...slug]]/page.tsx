import Link from 'next/link'
import { notFound } from 'next/navigation'
import { EndCta } from '@/components/marketing/chrome'
import { DOCS, docBySlug, type Block } from '@/lib/docs/pages'
import { Mono } from '@/components/ui/misc'

export function generateStaticParams() { return [{ slug: [] }, ...DOCS.map((d) => ({ slug: [d.slug] }))] }

export async function generateMetadata({ params }: { params: Promise<{ slug?: string[] }> }) {
  const { slug } = await params
  const d = slug?.[0] ? docBySlug(slug[0]) : null
  return { title: d ? d.title : 'Documentation' }
}

function Render({ b }: { b: Block }) {
  switch (b.t) {
    case 'p': return <p className="text-ink-2">{b.text}</p>
    case 'h': return <h2 className="pt-4 text-xl font-semibold tracking-tight">{b.text}</h2>
    case 'code': return <pre className="night overflow-x-auto rounded-lg border border-night-line bg-night p-4 text-[0.8125rem] leading-6 text-night-ink"><code className="mono">{b.text}</code></pre>
    case 'ul': return <ul className="list-disc space-y-1.5 pl-5 text-ink-2 marker:text-line-strong">{b.items.map((i) => <li key={i}>{i}</li>)}</ul>
    case 'note': return <p className="rounded-lg border border-line-strong bg-signal-soft/50 p-4 text-sm text-ink">{b.text}</p>
    case 'table': return (
      <div className="overflow-x-auto rounded-lg border border-line bg-surface">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-line bg-surface-2/60 text-xs text-ink-2"><tr>{b.head.map((h) => <th key={h} scope="col" className="px-3 py-2 font-medium">{h}</th>)}</tr></thead>
          <tbody>{b.rows.map((r, i) => <tr key={i} className="border-b border-line last:border-0 align-top">{r.map((c, j) => <td key={j} className="px-3 py-2 text-ink-2">{j === 0 || /^(\/|GET|POST|PUT|PATCH|DELETE)/.test(c) ? <Mono>{c}</Mono> : c}</td>)}</tr>)}</tbody>
        </table>
      </div>
    )
  }
}

export default async function DocsPage({ params }: { params: Promise<{ slug?: string[] }> }) {
  const { slug } = await params
  if (!slug || slug.length === 0) {
    return (
      <article>
        <h1 className="text-3xl font-semibold tracking-tight">Documentation</h1>
        <p className="mt-2 max-w-2xl text-ink-2">Start with the quick start, then read the pages for the parts you use.</p>
        <ul className="mt-8 divide-y divide-line border-y border-line">
          {DOCS.map((d) => <li key={d.slug}><Link href={`/docs/${d.slug}`} className="block py-4 hover:bg-surface-2/50"><span className="font-medium">{d.title}</span><span className="block text-sm text-ink-2">{d.summary}</span></Link></li>)}
        </ul>
      </article>
    )
  }
  const d = slug.length === 1 ? docBySlug(slug[0]!) : null
  if (!d) notFound()
  const i = DOCS.indexOf(d)
  return (
    <>
      <article className="space-y-4">
        <h1 className="text-3xl font-semibold tracking-tight">{d.title}</h1>
        <p className="text-lg text-ink-2">{d.summary}</p>
        {d.blocks.map((b, k) => <Render key={k} b={b} />)}
        <nav aria-label="Pages" className="flex justify-between gap-4 border-t border-line pt-6 text-sm">
          {i > 0 ? <Link href={`/docs/${DOCS[i - 1]!.slug}`} className="underline underline-offset-2">Previous: {DOCS[i - 1]!.title}</Link> : <span />}
          {i < DOCS.length - 1 ? <Link href={`/docs/${DOCS[i + 1]!.slug}`} className="underline underline-offset-2">Next: {DOCS[i + 1]!.title}</Link> : <span />}
        </nav>
      </article>
      <div className="-mx-4 mt-12 sm:-mx-6"><EndCta title="Try it on your own services." text="Sign up, register an upstream and send your first request through the gateway." /></div>
    </>
  )
}
