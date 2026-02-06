import 'server-only'
import { cache } from 'react'
import { cookies, headers } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { randomUUID } from 'node:crypto'
import { isProd } from '@/lib/env'
import { isDomainError } from '@/lib/errors'
import { safeNext } from '@/lib/utils'
import { getSessionUser, revokeSessionByToken, setLastWorkspace, type SessionInfo, type User } from '@/modules/identity'
import { listWorkspacesForUser, resolveEnv, resolveWorkspace, type EnvCtx, type WsCtx } from '@/modules/workspaces'
import { assertCan, type Action } from '@/modules/workspaces/rbac'

export const SESSION_COOKIE = () => (isProd() ? '__Host-portico_sid' : 'portico_sid')
export const THEME_COOKIE = 'portico_theme'
export { safeNext }

export async function setSessionCookie(token: string) {
  const jar = await cookies()
  jar.set(SESSION_COOKIE(), token, { httpOnly: true, secure: isProd(), sameSite: 'lax', path: '/', maxAge: 30 * 86_400 })
}

export async function clearSessionCookie() {
  const jar = await cookies()
  const token = jar.get(SESSION_COOKIE())?.value
  if (token) await revokeSessionByToken(token).catch(() => {})
  jar.delete(SESSION_COOKIE())
}

/** The saved theme follows the person to a new browser: copy it into the cookie the root layout reads. */
export async function applyThemePreference(user: Pick<User, 'preferences'>) {
  const jar = await cookies()
  const t = user.preferences.theme
  if (t === 'light' || t === 'dark') jar.set(THEME_COOKIE, t, { path: '/', maxAge: 365 * 86_400, sameSite: 'lax' })
  else jar.delete(THEME_COOKIE)
}

export const getRequestMeta = cache(async () => {
  const h = await headers()
  const fwd = h.get('x-forwarded-for')?.split(',')[0]?.trim()
  return { ip: fwd || h.get('x-real-ip') || undefined, userAgent: h.get('user-agent') ?? undefined, requestId: h.get('x-request-id') ?? randomUUID() }
})

export const getAuth = cache(async (): Promise<{ user: User; session: SessionInfo } | null> => {
  const jar = await cookies()
  return getSessionUser(jar.get(SESSION_COOKIE())?.value)
})

export const ONBOARDING_STEPS = ['profile', 'preferences', 'workspace', 'checklist'] as const
export const normalizeStep = (s: string | null | undefined) => (ONBOARDING_STEPS.includes(s as never) ? (s as string) : 'profile')

/** Where a signed-in person lands: unfinished onboarding, else the last visited workspace dashboard. */
export async function homeFor(user: User): Promise<string> {
  if (!user.onboardingDone) return `/onboarding/${normalizeStep(user.onboardingStep)}`
  const wss = await listWorkspacesForUser(user.id)
  const last = wss.find((w) => w.id === user.lastWorkspaceId && w.status !== 'pending_delete') ?? wss[0]
  return last ? `/app/w/${last.slug}/e/production/dashboard` : '/app/new'
}

/**
 * Gate for signed-in pages. Anonymous visitors go to /login (with a validated next), half-logged-in visitors to the code
 * prompt, and people with unfinished onboarding to their onboarding step. An unverified email does not block: the shell shows
 * a banner and only the actions that need a verified address refuse.
 */
export async function requireAuth(opts: { next?: string; allowUnfinishedOnboarding?: boolean } = {}) {
  const auth = await getAuth()
  const next = safeNext(opts.next ?? (await headers()).get('x-pathname') ?? '/app')
  if (!auth) redirect(`/login?next=${encodeURIComponent(next)}`)
  if (auth.session.mfaPending) redirect(`/verify-otp?next=${encodeURIComponent(next)}`)
  if (!auth.user.onboardingDone && !opts.allowUnfinishedOnboarding && auth.user.onboardingStep !== 'checklist') redirect(`/onboarding/${normalizeStep(auth.user.onboardingStep)}`)
  return auth
}

/** Login and signup pages bounce signed-in people to where they belong. */
export async function redirectIfSignedIn() {
  const auth = await getAuth()
  if (auth && !auth.session.mfaPending) redirect(await homeFor(auth.user))
}

const wsCache = cache(async (userId: string, name: string, slug: string) => {
  try { return await resolveWorkspace({ id: userId, displayName: name }, slug, await getRequestMeta()) } catch (e) { if (isDomainError(e) && e.code === 'NOT_FOUND') return null; throw e }
})

/** An unknown workspace and one you do not belong to are the same 404. */
export async function requireWorkspace(slug: string, action?: Action, path = 'dashboard') {
  const { user, session } = await requireAuth({ next: `/app/w/${slug}/e/production/${path}` })
  const ctx = await wsCache(user.id, user.displayName, slug)
  if (!ctx) notFound()
  if (action) assertAllowed(ctx, action)
  if (user.lastWorkspaceId !== ctx.workspace.id) await setLastWorkspace(user.id, ctx.workspace.id).catch(() => {})
  return { user, session, ctx: ctx as WsCtx }
}

export async function requireEnv(slug: string, envName: string, action?: Action, path = 'dashboard') {
  const base = await requireWorkspace(slug, undefined, path)
  if (envName !== 'production' && envName !== 'staging') notFound()
  const ctx: EnvCtx = await resolveEnv(base.ctx, envName)
  if (action) assertAllowed(ctx, action)
  return { user: base.user, session: base.session, ctx }
}

/** Pages show a "not allowed" screen rather than an error for role-gated sections. */
function assertAllowed(ctx: WsCtx | EnvCtx, action: Action) {
  try { assertCan(ctx, action) } catch (e) {
    if (isDomainError(e)) redirect(`/app/w/${ctx.workspace.slug}/forbidden?need=${encodeURIComponent(action)}`)
    throw e
  }
}

/** For server actions: re-resolves membership on every call (never trusts what the page rendered). */
export async function actionEnv(slug: string, envName: string) {
  const auth = await getAuth()
  if (!auth || auth.session.mfaPending) redirect('/login')
  const ws = await resolveWorkspace({ id: auth.user.id, displayName: auth.user.displayName }, slug, await getRequestMeta())
  return { user: auth.user, session: auth.session, ctx: await resolveEnv(ws, envName) }
}

export async function actionWorkspace(slug: string) {
  const auth = await getAuth()
  if (!auth || auth.session.mfaPending) redirect('/login')
  return { user: auth.user, session: auth.session, ctx: await resolveWorkspace({ id: auth.user.id, displayName: auth.user.displayName }, slug, await getRequestMeta()) }
}

export async function actionUser() {
  const auth = await getAuth()
  if (!auth || auth.session.mfaPending) redirect('/login')
  return { ...auth, meta: await getRequestMeta() }
}
