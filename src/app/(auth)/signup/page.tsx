import Link from 'next/link'
import { ActionForm, Input, SubmitButton } from '@/components/ui/form'
import { StatusPill } from '@/components/ui/misc'
import { PLANS } from '@/lib/plans'
import { money } from '@/lib/utils'
import { redirectIfSignedIn } from '@/lib/server/session'
import { OAuthButtons } from '../_components/oauth-buttons'
import { signupAction } from './actions'

export const metadata = { title: 'Sign up' }

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ plan?: string; invite?: string }> }) {
  await redirectIfSignedIn()
  const { plan, invite } = await searchParams
  const chosen = PLANS.find((p) => p.id === plan)
  return (
    <>
      <h1 className="text-3xl font-semibold tracking-tight">Create your account</h1>
      <p className="mt-2 text-sm text-ink-2">You will confirm your email next. Then a short setup gets your first route live.</p>
      {chosen && (
        <p className="mt-5 flex items-center justify-between gap-3 rounded-lg border border-line-strong bg-signal-soft/50 px-4 py-3 text-sm" role="status">
          <span><strong>{chosen.name} plan chosen.</strong> {chosen.priceCents === 0 ? 'No card needed.' : `${money(chosen.priceCents)} a month, simulated: no card is charged.`}</span>
          <Link href="/pricing" className="shrink-0 underline underline-offset-2">Change</Link>
        </p>
      )}
      <ActionForm action={signupAction} className="mt-6">
        {chosen && <input type="hidden" name="plan" value={chosen.id} />}
        {invite && <input type="hidden" name="invite" value={invite} />}
        <Input label="Name" name="name" autoComplete="name" required />
        <Input label="Work email" name="email" type="email" autoComplete="email" required />
        <Input label="Password" name="password" type="password" autoComplete="new-password" required minLength={8} hint="At least 8 characters." />
        <SubmitButton className="w-full" pendingLabel="Creating account...">Create account</SubmitButton>
      </ActionForm>
      <OAuthButtons verb="Sign up" />
      <p className="mt-6 text-sm text-ink-2">Already have an account? <Link href="/login" className="font-medium text-ink underline underline-offset-2">Log in</Link></p>
      <p className="mt-6 text-xs text-muted">{plan && !chosen && <StatusPill tone="warn">Unknown plan ignored</StatusPill>}</p>
    </>
  )
}
