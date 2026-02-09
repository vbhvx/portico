import { ActionForm, Input, SubmitButton } from '@/components/ui/form'
import { Dl, PageHeader, StatusPill, Surface, Mono } from '@/components/ui/misc'
import { run, str, type ActionState } from '@/lib/server/actions'
import { actionUser, requireAuth } from '@/lib/server/session'
import { formatTs } from '@/lib/utils'
import { listAccountActivity } from '@/modules/audit'
import { updatePreferences, updateProfile } from '@/modules/identity'
import { enabledProviders, listConnectedAccounts } from '@/modules/identity/oauth'
import { revalidatePath } from 'next/cache'

export const metadata = { title: 'Profile' }
export const dynamic = 'force-dynamic'

async function save(_p: ActionState, fd: FormData): Promise<ActionState> {
  'use server'
  return run(async () => {
    const { user } = await actionUser()
    await updateProfile(user.id, { displayName: str(fd, 'name') })
    await updatePreferences(user.id, { profile: { company: str(fd, 'company').slice(0, 80), jobRole: str(fd, 'role').slice(0, 80) } })
    revalidatePath('/app', 'layout')
    return { ok: true, message: 'Saved.' }
  })
}

export default async function Profile() {
  const { user } = await requireAuth({ next: '/app/profile' })
  const [activity, connected] = await Promise.all([listAccountActivity(user.id, 20), listConnectedAccounts(user.id)])
  const on = enabledProviders()
  return (
    <>
      <PageHeader title="Profile" />
      <div className="grid gap-6 lg:grid-cols-2">
        <Surface className="p-5">
          <h2 className="mb-3 font-medium">Personal information</h2>
          <ActionForm action={save}>
            <Input label="Name" name="name" defaultValue={user.displayName} required />
            <Input label="Company" name="company" defaultValue={user.preferences.profile?.company ?? ''} />
            <Input label="Role" name="role" defaultValue={user.preferences.profile?.jobRole ?? ''} />
            <SubmitButton variant="secondary">Save</SubmitButton>
          </ActionForm>
          <div className="mt-5"><Dl items={[['Email', <span key="e">{user.email} {user.emailVerified ? <StatusPill tone="ok">verified</StatusPill> : <StatusPill tone="warn">not verified</StatusPill>}</span>], ['Member since', user.createdAt.toISOString().slice(0, 10)]]} /></div>
        </Surface>
        <div className="space-y-6">
          <Surface className="p-5">
            <h2 className="mb-3 font-medium">Connected accounts</h2>
            {connected.length === 0 ? <p className="text-sm text-ink-2">None connected. {on.length === 0 ? 'Google and GitHub sign-in are not configured on this deployment.' : 'Sign in with a provider from the login page to link it.'}</p> : <ul className="space-y-1 text-sm">{connected.map((c) => <li key={c.provider}><span className="capitalize">{c.provider}</span> <span className="text-ink-2">{c.email}</span></li>)}</ul>}
          </Surface>
          <Surface className="p-5">
            <h2 className="mb-3 font-medium">Activity history</h2>
            {activity.length === 0 ? <p className="text-sm text-ink-2">Nothing yet.</p> : <ul className="space-y-1.5 text-sm">{activity.map((a) => <li key={a.id} className="flex justify-between gap-3"><Mono>{a.action}</Mono><span className="shrink-0 text-xs text-muted">{formatTs(a.createdAt)}</span></li>)}</ul>}
          </Surface>
        </div>
      </div>
    </>
  )
}
