import { newId } from '@/lib/ids'
import { tx as run, read, isUniqueViolation, type Tx } from '@/lib/db'
import { hashToken, randomToken } from '@/lib/crypto'
import { DomainError } from '@/lib/errors'
import { enforceRateLimit } from '@/lib/rate-limit'
import { append } from '@/modules/audit'
import { emailChangeMail, emailChangedNotice, lockoutMail, resetPasswordMail, send, verifyEmailMail } from '@/modules/mail'
import { assertPasswordPolicy, hashPassword, needsRehash, verifyPassword } from './password'
import { consumeToken, issueToken } from './tokens'

export interface ReqMeta { ip?: string; userAgent?: string; requestId?: string }

export interface UserPreferences {
  theme?: 'system' | 'light' | 'dark'
  notifications?: { email: boolean; product: boolean; usageAlerts: boolean }
  profile?: { company?: string; jobRole?: string }
  traffic?: 'internal' | 'partner' | 'public' | 'mixed'
  /** Plan picked on the pricing page before signup; applied when the first workspace is created. */
  chosenPlan?: 'free' | 'team' | 'scale'
}

export interface User {
  id: string; email: string; displayName: string; emailVerified: boolean
  status: 'active' | 'deactivated' | 'pending_delete' | 'deleted'
  hasPassword: boolean; totpEnabled: boolean; emailOtpEnabled: boolean
  preferences: UserPreferences; onboardingStep: string; onboardingDone: boolean
  lastWorkspaceId: string | null; locale: string; timezone: string; createdAt: Date
}

export const mapUser = (r: any): User => ({
  id: r.id, email: r.email, displayName: r.display_name, emailVerified: !!r.email_verified_at, status: r.status,
  hasPassword: !!r.password_hash, totpEnabled: !!r.totp_enabled_at, emailOtpEnabled: r.email_otp_enabled,
  preferences: r.preferences ?? {}, onboardingStep: r.onboarding_step, onboardingDone: !!r.onboarding_done_at,
  lastWorkspaceId: r.last_workspace_id, locale: r.locale, timezone: r.timezone, createdAt: r.created_at,
})

export const normalizeEmail = (e: string) => e.trim().toLowerCase()
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// Idle timeout 12 h, absolute lifetime 30 days (SYSTEM_ARCH 9.3).
export const SESSION_IDLE_HOURS = 12
export const SESSION_ABSOLUTE_DAYS = 30

// ------------------------------------------------------------------ sessions

export async function createSession(tx: Tx, userId: string, meta: ReqMeta, opts: { mfaPending?: boolean } = {}) {
  const token = randomToken(32)
  const id = newId('ses')
  await tx.query(
    `INSERT INTO sessions (id, user_id, token_hash, mfa_pending, ip, user_agent, expires_at, reauth_at)
     VALUES ($1,$2,$3,$4,$5,$6, now() + ($7 || ' hours')::interval, CASE WHEN $4 THEN NULL ELSE now() END)`,
    [id, userId, hashToken(token), !!opts.mfaPending, meta.ip ?? null, meta.userAgent?.slice(0, 300) ?? null, String(SESSION_IDLE_HOURS)],
  )
  return { id, token }
}

export interface SessionInfo { id: string; mfaPending: boolean; createdAt: Date; reauthAt: Date | null }

export async function getSessionUser(rawToken: string | undefined): Promise<{ user: User; session: SessionInfo } | null> {
  if (!rawToken) return null
  return run(async (tx) => {
    const r = await tx.one<any>(
      `SELECT s.id AS sid, s.mfa_pending, s.created_at AS s_created, s.last_seen_at, s.reauth_at, u.*
         FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > now()
          AND s.created_at > now() - ($2 || ' days')::interval AND u.status IN ('active','pending_delete')`,
      [hashToken(rawToken), String(SESSION_ABSOLUTE_DAYS)])
    if (!r) return null
    if (Date.now() - new Date(r.last_seen_at).getTime() > 60_000) {
      await tx.query(
        `UPDATE sessions SET last_seen_at = now(), expires_at = LEAST(now() + ($2 || ' hours')::interval, created_at + ($3 || ' days')::interval) WHERE id = $1`,
        [r.sid, String(SESSION_IDLE_HOURS), String(SESSION_ABSOLUTE_DAYS)])
    }
    return { user: mapUser(r), session: { id: r.sid, mfaPending: r.mfa_pending, createdAt: r.s_created, reauthAt: r.reauth_at } }
  })
}

export async function revokeSessionByToken(rawToken: string) {
  await run(async (tx) => {
    const r = await tx.one<{ user_id: string }>(`UPDATE sessions SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL RETURNING user_id`, [hashToken(rawToken)])
    if (r) await append(tx, { actorUserId: r.user_id, action: 'auth.logout' })
  })
}

export interface SessionRow { id: string; ip: string | null; userAgent: string | null; createdAt: Date; lastSeenAt: Date; current: boolean }

export async function listSessions(userId: string, currentId: string): Promise<SessionRow[]> {
  const rows = await read((tx) => tx.rows(`SELECT * FROM sessions WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > now() AND mfa_pending = false ORDER BY last_seen_at DESC`, [userId]))
  return rows.map((r) => ({ id: r.id, ip: r.ip, userAgent: r.user_agent, createdAt: r.created_at, lastSeenAt: r.last_seen_at, current: r.id === currentId }))
}

export async function revokeSession(userId: string, sessionId: string) {
  await run(async (tx) => {
    const r = await tx.query(`UPDATE sessions SET revoked_at = now() WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL`, [sessionId, userId])
    if (r.rowCount) await append(tx, { actorUserId: userId, action: 'session.revoked', targetType: 'session', targetId: sessionId })
  })
}

export async function revokeOtherSessions(userId: string, keepId: string) {
  await run(async (tx) => {
    await tx.query(`UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND id <> $2 AND revoked_at IS NULL`, [userId, keepId])
    await append(tx, { actorUserId: userId, action: 'session.revoked_all_others' })
  })
}

export const revokeAllSessions = (tx: Tx, userId: string) =>
  tx.query(`UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`, [userId])

// ------------------------------------------------------------------ signup & verification

export async function signup(input: { email: string; password: string; displayName: string; plan?: UserPreferences['chosenPlan'] }, meta: ReqMeta) {
  const email = normalizeEmail(input.email)
  const name = input.displayName.trim()
  if (!EMAIL_RE.test(email) || email.length > 254) throw new DomainError('VALIDATION', 'Enter a valid email address.', { field: 'email' })
  if (!name || name.length > 80) throw new DomainError('VALIDATION', 'Enter your name (up to 80 characters).', { field: 'displayName' })
  if (meta.ip) enforceRateLimit('auth', meta.ip, 10, 60)
  assertPasswordPolicy(input.password)
  const passwordHash = await hashPassword(input.password)
  const id = newId('usr')
  const prefs: UserPreferences = input.plan && ['free', 'team', 'scale'].includes(input.plan) ? { chosenPlan: input.plan } : {}
  try {
    return await run(async (tx) => {
      await tx.query(`INSERT INTO users (id, email, password_hash, display_name, preferences) VALUES ($1,$2,$3,$4,$5)`, [id, email, passwordHash, name, JSON.stringify(prefs)])
      const token = await issueToken(tx, id, 'verify')
      await send(tx, verifyEmailMail(email, name, token))
      await append(tx, { actorUserId: id, action: 'account.created', ip: meta.ip })
      const session = await createSession(tx, id, meta)
      return { userId: id, sessionToken: session.token }
    })
  } catch (e) {
    if (isUniqueViolation(e)) throw new DomainError('CONFLICT', 'An account with that email already exists. Log in instead.', { field: 'email' })
    throw e
  }
}

/** Consumes a verification or email-change token. Returns what happened so the page can say it. */
export async function verifyEmail(rawToken: string): Promise<{ userId: string; kind: 'verified' | 'changed' }> {
  return run(async (tx) => {
    const { userId, purpose, payload } = await consumeToken(tx, ['verify', 'email_change'], rawToken)
    if (purpose === 'email_change') {
      const old = await tx.one<{ email: string }>(`SELECT email FROM users WHERE id = $1`, [userId])
      try { await tx.query(`UPDATE users SET email = $2, email_verified_at = now() WHERE id = $1`, [userId, payload.email]) }
      catch (e) { if (isUniqueViolation(e)) throw new DomainError('CONFLICT', 'That address is already used by another account.'); throw e }
      if (old) await send(tx, emailChangedNotice(old.email, payload.email))
      await append(tx, { actorUserId: userId, action: 'account.email_changed', diff: { from: old?.email, to: payload.email } })
      return { userId, kind: 'changed' as const }
    }
    await tx.query(`UPDATE users SET email_verified_at = COALESCE(email_verified_at, now()) WHERE id = $1`, [userId])
    await append(tx, { actorUserId: userId, action: 'account.email_verified' })
    return { userId, kind: 'verified' as const }
  })
}

export async function resendVerification(userId: string) {
  enforceRateLimit('verify-resend', userId, 3, 600)
  await run(async (tx) => {
    const u = await tx.one<any>(`SELECT email, display_name, email_verified_at FROM users WHERE id = $1`, [userId])
    if (!u || u.email_verified_at) return
    const token = await issueToken(tx, userId, 'verify')
    await send(tx, verifyEmailMail(u.email, u.display_name, token))
  })
}

// ------------------------------------------------------------------ login

export type LoginOutcome =
  | { outcome: 'ok'; sessionToken: string; userId: string }
  | { outcome: 'mfa_required'; sessionToken: string; userId: string }

export async function login(input: { email: string; password: string; reactivate?: boolean }, meta: ReqMeta): Promise<LoginOutcome> {
  const email = normalizeEmail(input.email)
  if (meta.ip) enforceRateLimit('auth', meta.ip, 10, 60)
  enforceRateLimit('login-email', email, 10, 900)
  const u = await read((tx) => tx.one<any>(`SELECT * FROM users WHERE email = $1 AND status IN ('active','deactivated','pending_delete')`, [email]))
  if (u?.locked_until && new Date(u.locked_until) > new Date()) {
    throw new DomainError('ACCOUNT_LOCKED', 'Too many failed attempts. Try again later or reset your password.', { retry_after: Math.ceil((new Date(u.locked_until).getTime() - Date.now()) / 1000) })
  }
  const ok = await verifyPassword(u?.password_hash ?? null, input.password)
  if (!u || !ok) {
    if (u) {
      await run(async (tx) => {
        const n = u.failed_login_count + 1
        // 5 failures: exponential delay (1, 2, 4... minutes); 15 failures: 15-minute lock with an email notice.
        const lockMinutes = n >= 15 ? 15 : n >= 5 ? 2 ** (n - 5) : 0
        await tx.query(`UPDATE users SET failed_login_count = $2, locked_until = CASE WHEN $3::int > 0 THEN now() + ($3 || ' minutes')::interval ELSE locked_until END WHERE id = $1`, [u.id, n, String(lockMinutes)])
        if (n === 15) await send(tx, lockoutMail(u.email))
        await append(tx, { actorUserId: u.id, action: 'auth.login_failed', ip: meta.ip })
      })
    }
    throw new DomainError('UNAUTHENTICATED', 'Email or password is incorrect.')
  }
  // The password is correct, so it is safe to say the account is deactivated. Coming back is an explicit choice.
  if (u.status === 'deactivated' && !input.reactivate) {
    throw new DomainError('ACCOUNT_DEACTIVATED', 'This account is deactivated. Your data is kept for 30 days, and you can reactivate it now.')
  }
  return run(async (tx) => {
    if (needsRehash(u.password_hash)) await tx.query(`UPDATE users SET password_hash = $2 WHERE id = $1`, [u.id, await hashPassword(input.password)])
    const reactivated = u.status === 'deactivated'
    await tx.query(`UPDATE users SET failed_login_count = 0, locked_until = NULL, status = CASE WHEN status = 'deactivated' THEN 'active' ELSE status END, deactivated_at = NULL WHERE id = $1`, [u.id])
    if (reactivated) {
      const { resumeOwnedWorkspaces } = await import('@/modules/workspaces/lifecycle')
      await resumeOwnedWorkspaces(tx, u.id)
      await append(tx, { actorUserId: u.id, action: 'account.reactivated', ip: meta.ip })
    }
    const mfa = !!u.totp_enabled_at || u.email_otp_enabled
    const session = await createSession(tx, u.id, meta, { mfaPending: mfa })
    await append(tx, { actorUserId: u.id, action: mfa ? 'auth.password_ok_mfa_pending' : 'auth.login', ip: meta.ip })
    return { outcome: mfa ? 'mfa_required' : 'ok', sessionToken: session.token, userId: u.id } as LoginOutcome
  })
}

// ------------------------------------------------------------------ password reset

export async function requestPasswordReset(emailRaw: string, meta: ReqMeta) {
  const email = normalizeEmail(emailRaw)
  if (meta.ip) enforceRateLimit('auth', meta.ip, 10, 60)
  enforceRateLimit('reset-email', email, 3, 3600)
  // Always the same outcome, so the response never reveals whether the address exists.
  await run(async (tx) => {
    const u = await tx.one<any>(`SELECT id FROM users WHERE email = $1 AND status IN ('active','deactivated')`, [email])
    if (!u) return
    const token = await issueToken(tx, u.id, 'reset')
    await send(tx, resetPasswordMail(email, token))
    await append(tx, { actorUserId: u.id, action: 'auth.password_reset_requested', ip: meta.ip })
  })
}

export async function resetPassword(rawToken: string, newPassword: string, meta: ReqMeta) {
  assertPasswordPolicy(newPassword)
  const hash = await hashPassword(newPassword)
  await run(async (tx) => {
    const { userId } = await consumeToken(tx, ['reset'], rawToken)
    // A reset proves control of the inbox, so it also verifies the address. It signs the user out everywhere.
    await tx.query(`UPDATE users SET password_hash = $2, failed_login_count = 0, locked_until = NULL, email_verified_at = COALESCE(email_verified_at, now()) WHERE id = $1`, [userId, hash])
    await revokeAllSessions(tx, userId)
    await append(tx, { actorUserId: userId, action: 'auth.password_reset', ip: meta.ip })
  })
}

export async function changePassword(userId: string, current: string, next: string, keepSessionId: string) {
  assertPasswordPolicy(next)
  await run(async (tx) => {
    const u = await tx.one<any>(`SELECT password_hash FROM users WHERE id = $1 FOR UPDATE`, [userId])
    if (!(await verifyPassword(u?.password_hash ?? null, current))) throw new DomainError('UNAUTHENTICATED', 'Current password is incorrect.', { field: 'current' })
    await tx.query(`UPDATE users SET password_hash = $2 WHERE id = $1`, [userId, await hashPassword(next)])
    await tx.query(`UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND id <> $2 AND revoked_at IS NULL`, [userId, keepSessionId])
    await append(tx, { actorUserId: userId, action: 'auth.password_changed' })
  })
}

// ------------------------------------------------------------------ step-up and confirmation

export const REAUTH_WINDOW_MS = 10 * 60_000
export const hasRecentAuth = (s: SessionInfo) => (!!s.reauthAt && Date.now() - s.reauthAt.getTime() < REAUTH_WINDOW_MS) || Date.now() - s.createdAt.getTime() < REAUTH_WINDOW_MS

/** Sensitive actions (delete workspace, revoke all keys, change email) need a sign-in or password check in the last 10 minutes. */
export function requireRecentAuth(s: SessionInfo) {
  if (!hasRecentAuth(s)) throw new DomainError('REAUTH_REQUIRED', 'Confirm your password to continue.')
}

/** Password confirmation for destructive actions. Accounts without a password (OAuth only) confirm with an emailed code. */
export async function confirmCredential(user: User, credential: string, scope = 'confirm') {
  enforceRateLimit(scope, user.id, 5, 600)
  if (!credential) throw new DomainError('PASSWORD_REQUIRED', user.hasPassword ? 'Enter your password to confirm.' : 'Enter the emailed code to confirm.', { field: 'password' })
  if (user.hasPassword) {
    const row = await read((tx) => tx.one<{ password_hash: string }>(`SELECT password_hash FROM users WHERE id = $1`, [user.id]))
    if (!(await verifyPassword(row?.password_hash ?? null, credential))) throw new DomainError('UNAUTHENTICATED', 'Password is incorrect.', { field: 'password' })
  } else {
    const { verifyEmailOtpForUser } = await import('./mfa')
    if (!(await verifyEmailOtpForUser(user.id, credential))) throw new DomainError('UNAUTHENTICATED', 'That code is not valid.', { field: 'password' })
  }
}

export async function reauthenticate(user: User, sessionId: string, credential: string) {
  await confirmCredential(user, credential, 'reauth')
  await run((tx) => tx.query(`UPDATE sessions SET reauth_at = now() WHERE id = $1`, [sessionId]))
}

/** Creating clients and keys needs a verified address. */
export async function assertEmailVerified(userId: string, what: string) {
  const r = await read((tx) => tx.one<{ email_verified_at: Date | null }>(`SELECT email_verified_at FROM users WHERE id = $1`, [userId]))
  if (!r?.email_verified_at) throw new DomainError('EMAIL_NOT_VERIFIED', `Verify your email address to ${what}.`)
}

export async function requestEmailChange(user: User, session: SessionInfo, newEmailRaw: string, password: string) {
  requireRecentAuth(session)
  await confirmCredential(user, password, 'email-change')
  const email = normalizeEmail(newEmailRaw)
  if (!EMAIL_RE.test(email)) throw new DomainError('VALIDATION', 'Enter a valid email address.', { field: 'email' })
  if (email === user.email) throw new DomainError('VALIDATION', 'That is already your email.', { field: 'email' })
  await run(async (tx) => {
    const taken = await tx.one(`SELECT 1 FROM users WHERE email = $1`, [email])
    if (taken) throw new DomainError('CONFLICT', 'That address is already used by another account.', { field: 'email' })
    const token = await issueToken(tx, user.id, 'email_change', { email })
    await send(tx, emailChangeMail(email, token))
    await append(tx, { actorUserId: user.id, action: 'account.email_change_requested', diff: { to: email } })
  })
}

// ------------------------------------------------------------------ profile

export async function updateProfile(userId: string, input: { displayName: string; locale?: string; timezone?: string }) {
  const name = input.displayName.trim()
  if (!name || name.length > 80) throw new DomainError('VALIDATION', 'Name must be 1 to 80 characters.', { field: 'displayName' })
  if (input.timezone) { try { new Intl.DateTimeFormat('en', { timeZone: input.timezone }) } catch { throw new DomainError('VALIDATION', 'Unknown time zone.', { field: 'timezone' }) } }
  await run(async (tx) => {
    await tx.query(`UPDATE users SET display_name = $2, locale = COALESCE($3, locale), timezone = COALESCE($4, timezone) WHERE id = $1`, [userId, name, input.locale ?? null, input.timezone ?? null])
    await append(tx, { actorUserId: userId, action: 'profile.updated' })
  })
}

export async function updatePreferences(userId: string, prefs: UserPreferences) {
  await run((tx) => tx.query(`UPDATE users SET preferences = preferences || $2::jsonb WHERE id = $1`, [userId, JSON.stringify(prefs)]))
}

export async function setOnboardingStep(userId: string, step: string, done = false) {
  await run((tx) => tx.query(`UPDATE users SET onboarding_step = $2, onboarding_done_at = CASE WHEN $3 THEN COALESCE(onboarding_done_at, now()) ELSE onboarding_done_at END WHERE id = $1`, [userId, step, done]))
}

export async function setLastWorkspace(userId: string, workspaceId: string) {
  await run((tx) => tx.query(`UPDATE users SET last_workspace_id = $2 WHERE id = $1 AND last_workspace_id IS DISTINCT FROM $2`, [userId, workspaceId]))
}

export async function getUserById(id: string): Promise<User | null> {
  const r = await read((tx) => tx.one(`SELECT * FROM users WHERE id = $1`, [id]))
  return r ? mapUser(r) : null
}
