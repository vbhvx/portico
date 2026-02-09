import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { Wordmark } from '@/components/brand'
import { ActionForm, Check, Input, Select, SubmitButton } from '@/components/ui/form'
import { Surface, StatusPill } from '@/components/ui/misc'
import { buttonClass } from '@/components/ui/button'
import { getAuth, homeFor, normalizeStep, ONBOARDING_STEPS } from '@/lib/server/session'
import { launchChecklist } from '@/modules/onboarding'
import { listWorkspacesForUser } from '@/modules/workspaces'
import { cn, slugify } from '@/lib/utils'
import { finishAction, preferencesAction, profileAction, workspaceAction } from './actions'

export const metadata = { title: 'Set up your workspace' }
export const dynamic = 'force-dynamic'

const TITLES: Record<string, string> = { profile: 'About you', preferences: 'Preferences', workspace: 'Your first workspace', checklist: 'Launch checklist' }

export default async function OnboardingPage({ params }: { params: Promise<{ step: string }> }) {
  const { step } = await params
  if (!ONBOARDING_STEPS.includes(step as never)) notFound()
  const auth = await getAuth()
  if (!auth) redirect(`/login?next=${encodeURIComponent(`/onboarding/${step}`)}`)
  if (auth.session.mfaPending) redirect('/verify-otp')
  const { user } = auth
  if (user.onboardingDone && step !== 'checklist') redirect(await homeFor(user))
  // Forced in order: you cannot jump ahead of the step you have reached.
  const reached = ONBOARDING_STEPS.indexOf(normalizeStep(user.onboardingStep) as never)
  if (!user.onboardingDone && ONBOARDING_STEPS.indexOf(step as never) > reached) redirect(`/onboarding/${ONBOARDING_STEPS[reached]}`)
  const idx = ONBOARDING_STEPS.indexOf(step as never)
  const prefs = user.preferences

  return (
    <div className="mx-auto max-w-2xl px-4 py-10 sm:px-6">
      <div className="flex items-center justify-between"><Wordmark /><span className="text-sm text-muted">Step {idx + 1} of 4</span></div>
      <ol className="mt-6 flex gap-2" aria-label="Progress">
        {ONBOARDING_STEPS.map((s, i) => <li key={s} aria-current={i === idx ? 'step' : undefined} className={cn('h-1.5 flex-1 rounded-full', i <= idx ? 'bg-signal' : 'bg-line')}><span className="sr-only">{TITLES[s]}</span></li>)}
      </ol>
      <h1 className="mt-8 text-3xl font-semibold tracking-tight">{TITLES[step]}</h1>

      {step === 'profile' && (
        <>
          <p className="mt-2 text-ink-2">So your teammates know who made a change.</p>
          <ActionForm action={profileAction} className="mt-6">
            <Input label="Your name" name="name" defaultValue={user.displayName} required autoComplete="name" />
            <Input label="Company" name="company" defaultValue={prefs.profile?.company ?? ''} autoComplete="organization" />
            <Input label="Your role" name="role" defaultValue={prefs.profile?.jobRole ?? ''} placeholder="Platform engineer" />
            <SubmitButton>Continue</SubmitButton>
          </ActionForm>
        </>
      )}

      {step === 'preferences' && (
        <>
          <p className="mt-2 text-ink-2">You can change all of this later in Account settings.</p>
          <ActionForm action={preferencesAction} className="mt-6">
            <Select label="Theme" name="theme" defaultValue={prefs.theme ?? 'system'} options={[{ value: 'system', label: 'Match my device' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} />
            <fieldset className="space-y-3">
              <legend className="mb-1 text-sm font-medium">Email me about</legend>
              <Check name="notify" value="usage" label="Usage alerts" hint="At 80% and 100% of your monthly requests." defaultChecked={prefs.notifications?.usageAlerts ?? true} />
              <Check name="notify" value="email" label="Security and account notices" defaultChecked={prefs.notifications?.email ?? true} />
              <Check name="notify" value="product" label="Product updates" defaultChecked={prefs.notifications?.product ?? false} />
            </fieldset>
            <Select label="Typical traffic" name="traffic" defaultValue={prefs.traffic ?? 'mixed'} hint="Helps pick sensible first limits. Nothing is configured from it." options={[{ value: 'internal', label: 'Internal services calling each other' }, { value: 'partner', label: 'Partners and integrations' }, { value: 'public', label: 'Public apps and browsers' }, { value: 'mixed', label: 'A mix' }]} />
            <SubmitButton>Continue</SubmitButton>
          </ActionForm>
        </>
      )}

      {step === 'workspace' && await WorkspaceStep({ userId: user.id, defaultName: prefs.profile?.company || `${user.displayName}'s workspace` })}

      {step === 'checklist' && await ChecklistStep({ user })}
    </div>
  )
}

async function WorkspaceStep({ userId, defaultName }: { userId: string; defaultName: string }) {
  const existing = await listWorkspacesForUser(userId)
  const demo = `${process.env.APP_URL ?? 'http://localhost:3000'}/api/demo-upstream`
  return (
    <>
      <p className="mt-2 text-ink-2">A workspace holds your environments, routes and clients. It starts with production and staging; pick where the first upstream goes.</p>
      {existing.length > 0 && (
        <Surface className="mt-6 p-4">
          <p className="text-sm">You already belong to <strong>{existing[0]!.name}</strong>. You can skip this step and use it, or create a workspace of your own below.</p>
          <ActionForm action={workspaceAction} className="mt-3"><input type="hidden" name="mode" value="skip" /><SubmitButton variant="secondary">Use {existing[0]!.name}</SubmitButton></ActionForm>
        </Surface>
      )}
      <ActionForm action={workspaceAction} className="mt-6">
        <Input label="Workspace name" name="workspaceName" defaultValue={defaultName} required />
        <Input label="Workspace address" name="slug" defaultValue={slugify(defaultName)} hint="Lowercase letters, numbers and hyphens. Used in URLs." pattern="[a-z0-9-]{3,40}" />
        <Select label="First environment" name="environment" defaultValue="production" options={[{ value: 'production', label: 'Production' }, { value: 'staging', label: 'Staging' }]} />
        <fieldset className="space-y-4 rounded-lg border border-line p-4">
          <legend className="px-1 text-sm font-medium">First upstream</legend>
          <Input label="Name" name="upstreamName" defaultValue="demo-echo" />
          <Input label="Base URL" name="upstreamUrl" defaultValue={demo} hint="The service Portico forwards to. The prefilled URL is a bundled demo upstream that echoes requests; replace it with your own." />
        </fieldset>
        <SubmitButton pendingLabel="Creating workspace...">Create workspace</SubmitButton>
      </ActionForm>
    </>
  )
}

async function ChecklistStep({ user }: { user: NonNullable<Awaited<ReturnType<typeof getAuth>>>['user'] }) {
  const wss = await listWorkspacesForUser(user.id)
  const ws = wss.find((w) => w.id === user.lastWorkspaceId) ?? wss[0]
  if (!ws) return <p className="mt-4 text-ink-2">Create a workspace first.</p>
  const items = await launchChecklist(user, ws)
  const done = items.filter((i) => i.done).length
  return (
    <>
      <p className="mt-2 text-ink-2">Six things take you from nothing to a request you can read in the log. Do them in the console, in any order, then come back. {done} of {items.length} done.</p>
      <ol className="mt-6 divide-y divide-line rounded-lg border border-line bg-surface">
        {items.map((i) => (
          <li key={i.key} className="flex items-center justify-between gap-4 px-4 py-3">
            <div><p className="font-medium">{i.title}</p><p className="text-sm text-ink-2">{i.hint}</p></div>
            {i.done ? <StatusPill tone="ok">Done</StatusPill> : <Link href={i.href} className={buttonClass('secondary', 'sm')}>Do it</Link>}
          </li>
        ))}
      </ol>
      <div className="mt-8 flex flex-wrap items-center gap-3">
        <ActionForm action={finishAction} className="space-y-0"><SubmitButton>Finish onboarding</SubmitButton></ActionForm>
        <p className="text-sm text-muted">You can finish now; the same checklist stays on your dashboard until it is complete.</p>
      </div>
    </>
  )
}
