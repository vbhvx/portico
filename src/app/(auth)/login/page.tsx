import Link from 'next/link'
import { redirectIfSignedIn } from '@/lib/server/session'
import { safeNext } from '@/lib/utils'
import { OAuthButtons } from '../_components/oauth-buttons'
import { loginAction } from './actions'
import { LoginForm } from './login-form'

export const metadata = { title: 'Log in' }

const ERRORS: Record<string, string> = { oauth: 'Sign-in with that provider did not complete. Try again or use your email.', oauth_email: 'That provider account has no verified email address, so it cannot be used here.' }

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string; reset?: string }> }) {
  await redirectIfSignedIn()
  const { next, error, reset } = await searchParams
  const n = next ? safeNext(next, '') : ''
  return (
    <>
      <h1 className="text-3xl font-semibold tracking-tight">Log in</h1>
      {reset && <p role="status" className="mt-4 rounded-md border border-ok/40 bg-ok-soft px-3 py-2 text-sm text-ok">Password changed. You were signed out everywhere; log in with the new one.</p>}
      {error && ERRORS[error] && <p role="alert" className="mt-4 rounded-md border border-deny/40 bg-deny-soft px-3 py-2 text-sm text-deny">{ERRORS[error]}</p>}
      <LoginForm action={loginAction} next={n} />
      <p className="mt-3 text-sm"><Link href="/forgot-password" className="text-ink-2 underline underline-offset-2">Forgot password?</Link></p>
      <OAuthButtons next={n} />
      <p className="mt-6 text-sm text-ink-2">New to Portico? <Link href="/signup" className="font-medium text-ink underline underline-offset-2">Sign up</Link></p>
    </>
  )
}
