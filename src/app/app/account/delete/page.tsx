import Link from 'next/link'
import { ActionForm, Input, SubmitButton } from '@/components/ui/form'
import { PageHeader, Surface } from '@/components/ui/misc'
import { requireAuth } from '@/lib/server/session'
import { deletionPlan } from '@/modules/workspaces/lifecycle'
import { deactivateAction, deleteAccountAction, sendDeleteCodeAction } from './actions'
import { DeleteForm } from './delete-forms'

export const metadata = { title: 'Deactivate or delete account' }
export const dynamic = 'force-dynamic'

export default async function DeletePage() {
  const { user } = await requireAuth({ next: '/app/account/delete' })
  const plan = await deletionPlan(user.id)
  return (
    <>
      <PageHeader title="Deactivate or delete" sub="Two different things. Deactivation is reversible for 30 days; deletion is not." />
      <div className="grid max-w-4xl gap-6 lg:grid-cols-2">
        <Surface className="p-5">
          <h2 className="font-medium">Deactivate</h2>
          <p className="mt-1 text-sm text-ink-2">Signs you out everywhere. Workspaces you own stop serving traffic, so their keys stop working. Your data is kept for 30 days; logging in offers to reactivate it, which brings everything back.</p>
          <ActionForm action={deactivateAction} className="mt-4"><Input label="Your password" name="password" type="password" autoComplete="current-password" required /><SubmitButton variant="secondary">Deactivate my account</SubmitButton></ActionForm>
        </Surface>
        <Surface className="border-deny/40 p-5">
          <h2 className="font-medium text-deny">Delete permanently</h2>
          <p className="mt-1 text-sm text-ink-2">Removes your account and queues a purge of the workspaces you solely own, with their clients, keys and logs. It cannot be undone.</p>
          <ul className="mt-3 space-y-1 text-sm">
            {plan.willDelete.map((w) => <li key={w.id}>Deleted with you: <strong>{w.name}</strong></li>)}
            {plan.willLeave.map((w) => <li key={w.id} className="text-ink-2">You will leave: {w.name}</li>)}
            {plan.blocked.map((b) => <li key={b.id} role="alert" className="text-deny">Blocked: you own <strong>{b.name}</strong> with {b.members} members. <Link href={`/app/w/${b.slug}/members`} className="underline">Transfer ownership</Link> first.</li>)}
          </ul>
          <div className="mt-4"><DeleteForm action={deleteAccountAction} send={sendDeleteCodeAction} /></div>
        </Surface>
      </div>
    </>
  )
}
