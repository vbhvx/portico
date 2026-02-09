import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ActionForm, SubmitButton, Textarea } from '@/components/ui/form'
import { PageHeader, StatusPill } from '@/components/ui/misc'
import { cn, formatTs } from '@/lib/utils'
import { isDomainError } from '@/lib/errors'
import { requireAuth } from '@/lib/server/session'
import { getThread } from '@/modules/inbox'
import { replyAction, statusAction } from '../actions'

export const metadata = { title: 'Conversation' }
export const dynamic = 'force-dynamic'

export default async function Thread({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { user } = await requireAuth({ next: `/app/inbox/${id}` })
  const { thread, messages } = await getThread(user.id, id).catch((e) => { if (isDomainError(e)) notFound(); throw e })
  return (
    <>
      <p className="mb-2 text-sm"><Link href="/app/inbox" className="text-ink-2 underline underline-offset-2">Messages</Link></p>
      <PageHeader title={thread.subject}>
        <StatusPill tone={thread.status === 'open' ? 'ok' : 'neutral'}>{thread.status}</StatusPill>
        <ActionForm action={statusAction} className="space-y-0"><input type="hidden" name="id" value={id} /><input type="hidden" name="status" value={thread.status === 'open' ? 'closed' : 'open'} /><SubmitButton variant="secondary">{thread.status === 'open' ? 'Close conversation' : 'Reopen'}</SubmitButton></ActionForm>
      </PageHeader>
      <ol className="max-w-2xl space-y-3">{messages.map((m) => (
        <li key={m.id} className={cn('rounded-lg border p-4', m.author === 'user' ? 'border-line bg-surface' : 'border-line bg-surface-2/60')}>
          <p className="text-xs text-muted">{m.author === 'user' ? 'You' : 'Portico support (automated)'} · {formatTs(m.createdAt)}</p>
          <p className="mt-1 whitespace-pre-wrap text-sm">{m.body}</p>
        </li>))}</ol>
      {thread.status === 'open' ? (
        <ActionForm action={replyAction} className="mt-6 max-w-2xl" resetOnSuccess><input type="hidden" name="id" value={id} /><Textarea label="Reply" name="body" rows={3} required /><SubmitButton>Send reply</SubmitButton></ActionForm>
      ) : <p className="mt-6 text-sm text-ink-2">This conversation is closed. Reopen it to reply.</p>}
    </>
  )
}
