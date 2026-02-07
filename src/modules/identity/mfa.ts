import { randomBytes } from 'node:crypto'
import * as OTPAuth from 'otpauth'
import QRCode from 'qrcode'
import { newId } from '@/lib/ids'
import { tx as run, read, type Tx } from '@/lib/db'
import { decrypt, encrypt, hashToken } from '@/lib/crypto'
import { DomainError } from '@/lib/errors'
import { enforceRateLimit } from '@/lib/rate-limit'
import { kv } from '@/lib/kv'
import { append } from '@/modules/audit'
import { otpMail, send } from '@/modules/mail'
import { issueOtp, verifyOtp } from './tokens'

const totpFor = (secretBase32: string, email: string) =>
  new OTPAuth.TOTP({ issuer: 'Portico', label: email, algorithm: 'SHA1', digits: 6, period: 30, secret: OTPAuth.Secret.fromBase32(secretBase32) })

/** RFC 6238, one step of drift either side; a step that was already used is rejected (replay guard). */
function checkTotp(userId: string, secretBase32: string, email: string, code: string): boolean {
  const clean = code.replace(/\s/g, '')
  if (!/^\d{6}$/.test(clean)) return false
  const delta = totpFor(secretBase32, email).validate({ token: clean, window: 1 })
  if (delta === null) return false
  const step = Math.floor(Date.now() / 30_000) + delta
  const key = `totp:${userId}:${step}`
  if (kv.get(key)) return false
  kv.set(key, '1', 120)
  return true
}

export async function beginTotpSetup(userId: string) {
  const u = await read((tx) => tx.one<any>(`SELECT email, totp_enabled_at FROM users WHERE id = $1`, [userId]))
  if (!u) throw new DomainError('NOT_FOUND', 'User not found')
  if (u.totp_enabled_at) throw new DomainError('CONFLICT', 'Authenticator app is already enabled.')
  const secret = new OTPAuth.Secret({ size: 20 }).base32
  await run((tx) => tx.query(`UPDATE users SET totp_secret_enc = $2 WHERE id = $1`, [userId, encrypt(secret)]))
  const uri = totpFor(secret, u.email).toString()
  return { secret, uri, qrDataUrl: await QRCode.toDataURL(uri, { margin: 1, width: 192 }) }
}

function newRecoveryCodes(): string[] {
  return Array.from({ length: 10 }, () => { const b = randomBytes(5).toString('hex'); return `${b.slice(0, 5)}-${b.slice(5)}` })
}
const hashRecovery = (code: string) => hashToken(`recovery:${code.trim().toLowerCase()}`)

async function storeRecoveryCodes(tx: Tx, userId: string): Promise<string[]> {
  const codes = newRecoveryCodes()
  await tx.query(`DELETE FROM recovery_codes WHERE user_id = $1`, [userId])
  for (const c of codes) await tx.query(`INSERT INTO recovery_codes (id, user_id, code_hash) VALUES ($1,$2,$3)`, [newId('rcv'), userId, hashRecovery(c)])
  return codes
}

export async function confirmTotpSetup(userId: string, code: string): Promise<string[]> {
  enforceRateLimit('totp-setup', userId, 10, 600)
  return run(async (tx) => {
    const u = await tx.one<any>(`SELECT email, totp_secret_enc, totp_enabled_at FROM users WHERE id = $1 FOR UPDATE`, [userId])
    if (!u?.totp_secret_enc || u.totp_enabled_at) throw new DomainError('CONFLICT', 'Start setup again.')
    if (!checkTotp(userId, decrypt(u.totp_secret_enc), u.email, code)) throw new DomainError('VALIDATION', 'That code is not right. Check your authenticator app and try again.', { field: 'code' })
    await tx.query(`UPDATE users SET totp_enabled_at = now() WHERE id = $1`, [userId])
    const codes = await storeRecoveryCodes(tx, userId)
    await append(tx, { actorUserId: userId, action: 'mfa.totp_enabled' })
    return codes
  })
}

export async function regenerateRecoveryCodes(userId: string): Promise<string[]> {
  return run(async (tx) => {
    const codes = await storeRecoveryCodes(tx, userId)
    await append(tx, { actorUserId: userId, action: 'mfa.recovery_codes_regenerated' })
    return codes
  })
}

export async function disableTotp(userId: string) {
  await run(async (tx) => {
    await tx.query(`UPDATE users SET totp_secret_enc = NULL, totp_enabled_at = NULL WHERE id = $1`, [userId])
    await tx.query(`DELETE FROM recovery_codes WHERE user_id = $1`, [userId])
    await append(tx, { actorUserId: userId, action: 'mfa.totp_disabled' })
  })
}

export async function setEmailOtpEnabled(userId: string, enabled: boolean) {
  if (enabled) { const { assertEmailVerified } = await import('./index'); await assertEmailVerified(userId, 'turn on emailed codes') }
  await run(async (tx) => {
    await tx.query(`UPDATE users SET email_otp_enabled = $2 WHERE id = $1`, [userId, enabled])
    await append(tx, { actorUserId: userId, action: enabled ? 'mfa.email_otp_enabled' : 'mfa.email_otp_disabled' })
  })
}

export async function sendEmailOtp(userId: string, purpose = 'sign in') {
  enforceRateLimit('otp-send', userId, 5, 600)
  await run(async (tx) => {
    const u = await tx.one<any>(`SELECT email FROM users WHERE id = $1`, [userId])
    if (!u) return
    await send(tx, otpMail(u.email, await issueOtp(tx, userId), purpose))
  })
}

export const verifyEmailOtpForUser = (userId: string, code: string) => run((tx) => verifyOtp(tx, userId, code))

export type MfaMethod = 'totp' | 'email' | 'recovery'

/** Completes a pending login. 5 attempts per 10 minutes per user across all methods. */
export async function completeMfa(userId: string, sessionId: string, method: MfaMethod, code: string): Promise<void> {
  enforceRateLimit('mfa', userId, 5, 600)
  const ok = await run(async (tx) => {
    const u = await tx.one<any>(`SELECT email, totp_secret_enc, totp_enabled_at, email_otp_enabled FROM users WHERE id = $1 FOR UPDATE`, [userId])
    if (!u) return false
    let good = false
    if (method === 'totp' && u.totp_enabled_at) good = checkTotp(userId, decrypt(u.totp_secret_enc), u.email, code)
    else if (method === 'email') good = await verifyOtp(tx, userId, code)
    else if (method === 'recovery') {
      const r = await tx.query(`UPDATE recovery_codes SET used_at = now() WHERE user_id = $1 AND code_hash = $2 AND used_at IS NULL`, [userId, hashRecovery(code)])
      good = (r.rowCount ?? 0) > 0
      if (good) await append(tx, { actorUserId: userId, action: 'mfa.recovery_code_used' })
    }
    if (good) {
      await tx.query(`UPDATE sessions SET mfa_pending = false, reauth_at = now() WHERE id = $1 AND user_id = $2`, [sessionId, userId])
      await append(tx, { actorUserId: userId, action: 'auth.login', targetType: 'session', targetId: sessionId })
    }
    return good
  })
  if (!ok) throw new DomainError('UNAUTHENTICATED', 'That code is not valid. Check it and try again.', { field: 'code' })
}

export async function mfaStatus(userId: string) {
  const u = await read((tx) => tx.one<any>(`SELECT totp_enabled_at, email_otp_enabled FROM users WHERE id = $1`, [userId]))
  const n = u?.totp_enabled_at ? (await read((tx) => tx.one<{ n: number }>(`SELECT count(*)::int AS n FROM recovery_codes WHERE user_id = $1 AND used_at IS NULL`, [userId])))?.n ?? 0 : 0
  return { totp: !!u?.totp_enabled_at, emailOtp: !!u?.email_otp_enabled, recoveryRemaining: n }
}
