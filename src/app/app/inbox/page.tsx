import Link from 'next/link'
import { ActionForm, Input, Select, SubmitButton, Textarea } from '@/components/ui/form'
import { EmptyState, PageHeader, StatusPill, Surface } from '@/components/ui/misc'
import { requireAuth } from '@/lib/server/session'
import { timeAgo } from '@/lib/utils'
import { CATEGORIES, listThreads } from '@/modules/inbox'
import { newThreadAction } from './actions'

export const metadata = { title: 'Messages' }
export const dynamic = 'force-dynamic'

export default async function Inbox({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { user } = await requireAuth({ next: '/app/inbox' })
  const { status } = await searchParams
  const f = status === 'closed' ? 'closed' : status === 'open' ? 'open' : undefined
  const threads = await listThreads(user.id, f)
  return (
    <>
      <PageHeader title="Messages" sub="Your conversations with support.">
        <nav aria-label="Filter" className="flex gap-3 text-sm">{[['', 'All'], ['open', 'Open'], ['closed', 'Closed']].map(([v, l]) => <Link key={v} href={v ? `/app/inbox?status=${v}` : '/app/inbox'} aria-current={(f ?? '') === v ? 'true' : undefined} className={(f ?? '') === v ? 'font-medium underline underline-offset-4' : 'text-ink-2'}>{l}</Link>)}</nav>
      </PageHeader>
      {threads.length === 0 ? <EmptyState title="No conversations">Start one below, or from Help and support.</EmptyState> : (
        <Surface className="divide-y divide-line">{threads.map((t) => (
          <Link key={t.id} href={`/app/inbox/${t.id}`} className="block px-4 py-3 hover:bg-surface-2/50">
            <div className="flex items-center justify-between gap-3"><span className="font-medium">{t.subject}</span><span className="flex items-center gap-2"><StatusPill tone={t.status === 'open' ? 'ok' : 'neutral'}>{t.status}</StatusPill><span className="text-xs text-muted">{timeAgo(t.updatedAt)}</span></span></div>
            <p className="mt-0.5 line-clamp-1 text-sm text-ink-2">{t.lastBody}</p>
          </Link>))}</Surface>
      )}
      <Surface className="mt-8 max-w-2xl p-5">
        <h2 className="mb-3 font-medium">New message</h2>
        <ActionForm action={newThreadAction}>
          <Input label="Subject" name="subject" required />
          <Select label="Topic" name="category" options={CATEGORIES.map((c) => ({ value: c, label: c }))} />
          <Textarea label="Message" name="body" rows={4} required />
          <SubmitButton>Send</SubmitButton>
        </ActionForm>
      </Surface>
    </>
  )
}
