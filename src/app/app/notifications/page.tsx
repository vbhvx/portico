import Link from 'next/link'
import { ActionForm, SubmitButton } from '@/components/ui/form'
import { EmptyState, PageHeader, Surface } from '@/components/ui/misc'
import { run, type ActionState } from '@/lib/server/actions'
import { actionUser, requireAuth } from '@/lib/server/session'
import { timeAgo } from '@/lib/utils'
import { listNotifications, markAllRead } from '@/modules/notifications'
import { revalidatePath } from 'next/cache'

export const metadata = { title: 'Notifications' }
export const dynamic = 'force-dynamic'

async function markAll(_p: ActionState): Promise<ActionState> {
  'use server'
  return run(async () => { const { user } = await actionUser(); await markAllRead(user.id); revalidatePath('/app', 'layout'); return { ok: true } })
}

export default async function Notifications() {
  const { user } = await requireAuth({ next: '/app/notifications' })
  const { items, unread } = await listNotifications(user.id)
  return (
    <>
      <PageHeader title="Notifications" sub={unread ? `${unread} unread` : 'All caught up'}>
        {unread > 0 && <ActionForm action={markAll} className="space-y-0"><SubmitButton variant="secondary">Mark all read</SubmitButton></ActionForm>}
      </PageHeader>
      {items.length === 0 ? <EmptyState title="Nothing yet">Key revocations, quota alerts and new members show up here.</EmptyState> : (
        <Surface className="divide-y divide-line">{items.map((n) => (
          <div key={n.id} className="flex items-start justify-between gap-4 px-4 py-3">
            <div><p className={n.read ? 'text-ink-2' : 'font-medium'}>{n.href ? <Link href={n.href} className="hover:underline">{n.title}</Link> : n.title}</p>{n.body && <p className="text-sm text-ink-2">{n.body}</p>}</div>
            <span className="shrink-0 text-xs text-muted">{!n.read && <span className="mr-2 text-signal">new</span>}{timeAgo(n.createdAt)}</span>
          </div>))}</Surface>
      )}
    </>
  )
}
