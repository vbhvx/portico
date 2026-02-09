import Link from 'next/link'
import { ActionForm, Input, Select, SubmitButton, Textarea } from '@/components/ui/form'
import { EmptyState, PageHeader, Surface } from '@/components/ui/misc'
import { run, str, type ActionState } from '@/lib/server/actions'
import { actionUser, requireAuth } from '@/lib/server/session'
import { searchArticles } from '@/lib/help/articles'
import { CATEGORIES, createThread } from '@/modules/inbox'
import { redirect } from 'next/navigation'

export const metadata = { title: 'Help and support' }
export const dynamic = 'force-dynamic'

async function ticket(_p: ActionState, fd: FormData): Promise<ActionState> {
  'use server'
  return run(async () => {
    const { user } = await actionUser()
    const t = await createThread(user.id, { subject: str(fd, 'subject'), body: str(fd, 'body'), category: str(fd, 'category'), workspaceId: user.lastWorkspaceId })
    redirect(`/app/inbox/${t.id}`)
  })
}

export default async function Support({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await requireAuth({ next: '/app/account/support' })
  const { q = '' } = await searchParams
  const results = searchArticles(q)
  return (
    <>
      <PageHeader title="Help and support" sub="Search the help articles, or open a support request. Replies arrive in Messages." />
      <form method="get" role="search" className="mb-6 flex max-w-xl gap-2"><input name="q" defaultValue={q} placeholder="Search, e.g. 429 or rotate" aria-label="Search help" className="h-10 flex-1 rounded-md border border-line-strong bg-surface px-3 text-sm" /><button className="h-10 rounded-md bg-ink px-4 text-sm font-medium text-bg">Search</button></form>
      <div className="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
        <section aria-label="Articles">
          {results.length === 0 ? <EmptyState title="No article matches">Try fewer words, or send us a request.</EmptyState> : (
            <div className="space-y-2">{results.map((a) => (
              <details key={a.slug} className="rounded-lg border border-line bg-surface" open={results.length === 1}><summary className="cursor-pointer px-4 py-3 font-medium">{a.title}</summary><p className="border-t border-line px-4 py-3 text-sm text-ink-2">{a.body}</p></details>))}</div>
          )}
          <p className="mt-4 text-sm text-ink-2">More in the <Link href="/docs" className="underline underline-offset-2">documentation</Link>.</p>
        </section>
        <Surface className="p-5">
          <h2 className="mb-1 font-medium">Contact support</h2>
          <p className="mb-3 text-sm text-ink-2">This opens a conversation in Messages. The desk is simulated in this build: you get an automatic acknowledgement.</p>
          <ActionForm action={ticket}><Input label="Subject" name="subject" required defaultValue={q ? `Question about ${q}` : ''} /><Select label="Topic" name="category" options={CATEGORIES.map((c) => ({ value: c, label: c }))} /><Textarea label="What happened" name="body" rows={5} required /><SubmitButton>Send request</SubmitButton></ActionForm>
        </Surface>
      </div>
    </>
  )
}
