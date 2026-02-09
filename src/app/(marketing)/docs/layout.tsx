import Link from 'next/link'
import { DOCS } from '@/lib/docs/pages'

export default function DocsLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:px-6 lg:grid-cols-[14rem_1fr]">
      <nav aria-label="Documentation" className="lg:sticky lg:top-24 lg:self-start">
        <p className="mb-2 text-sm font-medium">Documentation</p>
        <ul className="flex flex-wrap gap-x-4 gap-y-1 lg:block lg:space-y-1">
          {DOCS.map((d) => <li key={d.slug}><Link href={`/docs/${d.slug}`} className="block rounded px-2 py-1 text-sm text-ink-2 hover:bg-surface-2 hover:text-ink">{d.title}</Link></li>)}
        </ul>
      </nav>
      <div className="min-w-0">{children}</div>
    </div>
  )
}
