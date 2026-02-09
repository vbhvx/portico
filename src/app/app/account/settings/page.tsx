import { revalidatePath } from 'next/cache'
import Link from 'next/link'
import { ActionForm, Check, Input, Select, SubmitButton } from '@/components/ui/form'
import { PageHeader, Surface } from '@/components/ui/misc'
import { run, str, strs, type ActionState } from '@/lib/server/actions'
import { actionUser, applyThemePreference, requireAuth } from '@/lib/server/session'
import { updatePreferences, updateProfile, type UserPreferences } from '@/modules/identity'
import { listWorkspacesForUser } from '@/modules/workspaces'

export const metadata = { title: 'Account settings' }
export const dynamic = 'force-dynamic'

async function save(_p: ActionState, fd: FormData): Promise<ActionState> {
  'use server'
  return run(async () => {
    const { user } = await actionUser()
    await updateProfile(user.id, { displayName: str(fd, 'name'), locale: str(fd, 'locale') || 'en', timezone: str(fd, 'timezone') || 'UTC' })
    const n = strs(fd, 'notify')
    const theme = (['system', 'light', 'dark'] as const).find((t) => t === str(fd, 'theme')) ?? 'system'
    const prefs: UserPreferences = { theme, notifications: { email: n.includes('email'), product: n.includes('product'), usageAlerts: n.includes('usage') } }
    await updatePreferences(user.id, prefs)
    await applyThemePreference({ preferences: prefs })
    revalidatePath('/app', 'layout')
    return { ok: true, message: 'Saved.' }
  })
}

const ZONES = ['UTC', 'Europe/London', 'Europe/Berlin', 'America/New_York', 'America/Chicago', 'America/Los_Angeles', 'Asia/Kolkata', 'Asia/Singapore', 'Asia/Tokyo', 'Australia/Sydney']

export default async function AccountSettings() {
  const { user } = await requireAuth({ next: '/app/account/settings' })
  const wss = await listWorkspacesForUser(user.id)
  const p = user.preferences
  return (
    <>
      <PageHeader title="Account settings" />
      <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
        <Surface className="p-5">
          <ActionForm action={save}>
            <Input label="Name" name="name" defaultValue={user.displayName} required />
            <div className="grid gap-4 sm:grid-cols-2">
              <Select label="Language" name="locale" defaultValue={user.locale} hint="The interface is in English only; this sets date formats." options={[{ value: 'en', label: 'English' }]} />
              <Select label="Time zone" name="timezone" defaultValue={user.timezone} options={ZONES.map((z) => ({ value: z, label: z }))} />
            </div>
            <Select label="Theme" name="theme" defaultValue={p.theme ?? 'system'} options={[{ value: 'system', label: 'Match my device' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} />
            <fieldset className="space-y-3"><legend className="mb-1 text-sm font-medium">Notifications</legend>
              <Check name="notify" value="usage" label="Usage alerts at 80% and 100%" defaultChecked={p.notifications?.usageAlerts ?? true} />
              <Check name="notify" value="email" label="Security and account notices" defaultChecked={p.notifications?.email ?? true} />
              <Check name="notify" value="product" label="Product updates" defaultChecked={p.notifications?.product ?? false} /></fieldset>
            <SubmitButton>Save settings</SubmitButton>
          </ActionForm>
        </Surface>
        <div className="space-y-6">
          <Surface className="p-5"><h2 className="mb-2 font-medium">Workspaces</h2><ul className="space-y-2 text-sm">{wss.map((w) => <li key={w.id} className="flex items-center justify-between"><span>{w.name} <span className="text-ink-2">({w.role})</span></span>{(w.role === 'owner' || w.role === 'admin') && <Link href={`/app/w/${w.slug}/settings`} className="underline underline-offset-2">Settings</Link>}</li>)}</ul></Surface>
          <Surface className="p-5"><h2 className="mb-2 font-medium">Leaving Portico</h2><p className="text-sm text-ink-2">Deactivate to pause everything for 30 days, or delete the account for good.</p><Link href="/app/account/delete" className="mt-3 inline-block text-sm font-medium text-deny underline underline-offset-2">Deactivate or delete my account</Link></Surface>
        </div>
      </div>
    </>
  )
}
