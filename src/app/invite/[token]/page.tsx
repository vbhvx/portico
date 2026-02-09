import Link from 'next/link'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { Wordmark } from '@/components/brand'
import { buttonClass } from '@/components/ui/button'
import { ActionForm, SubmitButton } from '@/components/ui/form'
import { run, type ActionState } from '@/lib/server/actions'
import { actionUser, getAuth } from '@/lib/server/session'
import { acceptInvitation, previewInvitation } from '@/modules/workspaces'

export const metadata = { title: 'Invitation', robots: { index: false } }
export const dynamic = 'force-dynamic'

async function accept(_p: ActionState, fd: FormData): Promise<ActionState> {
  'use server'
  return run(async () => {
    const { user } = await actionUser()
    const r = await acceptInvitation({ id: user.id, email: user.email, displayName: user.displayName }, String(fd.get('token')))
    ;(await cookies()).delete('portico_invite')
    redirect(`/app/w/${r.slug}/e/production/dashboard`)
  })
}

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const p = await previewInvitation(token)
  const auth = await getAuth()
  const next = encodeURIComponent(`/invite/${token}`)
  return (
    <main id="main" className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-6 py-12">
      <Wordmark />
      {!p || p.state !== 'pending' ? (
        <>
          <h1 className="mt-8 text-2xl font-semibold tracking-tight">This invitation is not available</h1>
          <p className="mt-2 text-ink-2">{!p ? 'The link is not valid.' : p.state === 'expired' ? 'It has expired. Ask the person who invited you to send a new one.' : p.state === 'accepted' ? 'It was already accepted.' : 'It was withdrawn.'}</p>
          <Link href="/login" className={buttonClass('primary', 'md', 'mt-6')}>Log in</Link>
        </>
      ) : (
        <>
          <h1 className="mt-8 text-2xl font-semibold tracking-tight">Join {p.workspaceName}</h1>
          <p className="mt-2 text-ink-2">You were invited as <strong className="text-ink">{p.role}</strong> using <strong className="text-ink">{p.email}</strong>.</p>
          {auth ? (
            auth.user.email.toLowerCase() === p.email.toLowerCase() ? (
              <ActionForm action={accept} className="mt-6"><input type="hidden" name="token" value={token} /><SubmitButton pendingLabel="Joining...">Accept invitation</SubmitButton></ActionForm>
            ) : <p role="alert" className="mt-6 rounded-md border border-deny/40 bg-deny-soft px-3 py-2 text-sm text-deny">You are signed in as {auth.user.email}. Log out and sign in as {p.email} to accept.</p>
          ) : (
            <div className="mt-6 flex gap-3">
              <Link href={`/login?next=${next}`} className={buttonClass('primary')}>Log in to accept</Link>
              <Link href={`/signup?invite=${encodeURIComponent(token)}`} className={buttonClass('secondary')}>Sign up</Link>
            </div>
          )}
        </>
      )}
    </main>
  )
}
