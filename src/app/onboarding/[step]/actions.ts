'use server'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { isDomainError } from '@/lib/errors'
import { run, str, strs, type ActionState } from '@/lib/server/actions'
import { actionUser, applyThemePreference, homeFor } from '@/lib/server/session'
import { getUserById, setOnboardingStep, updatePreferences, updateProfile, type UserPreferences } from '@/modules/identity'
import { createWorkspace, listWorkspacesForUser, resolveEnv, resolveWorkspace } from '@/modules/workspaces'
import { createUpstream } from '@/modules/config/upstreams'
import { previewInvitation } from '@/modules/workspaces'

export async function profileAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { user } = await actionUser()
    await updateProfile(user.id, { displayName: str(fd, 'name') })
    await updatePreferences(user.id, { profile: { company: str(fd, 'company').slice(0, 80), jobRole: str(fd, 'role').slice(0, 80) } })
    await setOnboardingStep(user.id, 'preferences')
    redirect('/onboarding/preferences')
  })
}

export async function preferencesAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { user } = await actionUser()
    const theme = (['system', 'light', 'dark'] as const).find((t) => t === str(fd, 'theme')) ?? 'system'
    const traffic = (['internal', 'partner', 'public', 'mixed'] as const).find((t) => t === str(fd, 'traffic')) ?? 'mixed'
    const n = strs(fd, 'notify')
    const prefs: UserPreferences = { theme, traffic, notifications: { email: n.includes('email'), product: n.includes('product'), usageAlerts: n.includes('usage') } }
    await updatePreferences(user.id, prefs)
    await applyThemePreference({ preferences: prefs })
    await setOnboardingStep(user.id, 'workspace')
    redirect('/onboarding/workspace')
  })
}

export async function workspaceAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { user, meta } = await actionUser()
    const existing = await listWorkspacesForUser(user.id)
    const kind = str(fd, 'environment') === 'staging' ? 'staging' : 'production'
    if (!(str(fd, 'mode') === 'skip' && existing.length)) {
      const created = await createWorkspace(user.id, { name: str(fd, 'workspaceName'), slug: str(fd, 'slug') || undefined, planId: user.preferences.chosenPlan }, { ip: meta.ip })
      const slug = created.slug
      const ws = await resolveWorkspace({ id: user.id, displayName: user.displayName }, slug)
      const env = await resolveEnv(ws, kind)
      const name = str(fd, 'upstreamName')
      const url = str(fd, 'upstreamUrl')
      if (name || url) {
        try { await createUpstream(env, { name, base_url: url }) } catch (e) {
          // The workspace exists now; report the upstream problem against its field and let them retry from the console.
          if (isDomainError(e)) return { ok: false, error: `${e.message} Your workspace was created; you can add the upstream from the checklist.`, field: e.extra.field === 'name' ? 'upstreamName' : 'upstreamUrl' }
          throw e
        }
      }
    }
    await setOnboardingStep(user.id, 'checklist')
    redirect('/onboarding/checklist')
  })
}

export async function finishAction(_p?: ActionState, _fd?: FormData): Promise<ActionState> {
  return run(async () => {
    const { user } = await actionUser()
    await setOnboardingStep(user.id, 'checklist', true)
    // A pending invitation the visitor opened before signing up takes priority over the dashboard.
    const jar = await cookies()
    const token = jar.get('portico_invite')?.value
    if (token) {
      const p = await previewInvitation(token).catch(() => null)
      if (p?.state === 'pending') redirect(`/invite/${encodeURIComponent(token)}`)
      jar.delete('portico_invite')
    }
    redirect(await homeFor((await getUserById(user.id))!))
  })
}


