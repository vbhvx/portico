import { randomInt } from 'node:crypto'
import { newId } from '@/lib/ids'
import { hashToken, randomToken } from '@/lib/crypto'
import { DomainError } from '@/lib/errors'
import type { Tx } from '@/lib/db'

export type TokenPurpose = 'verify' | 'reset' | 'otp' | 'email_change'
const TTL_SECONDS: Record<TokenPurpose, number> = { verify: 24 * 3600, reset: 3600, otp: 10 * 60, email_change: 3600 }

/** Issues a single-use token (32 random bytes, stored hashed); earlier unconsumed tokens for the same purpose are invalidated. */
export async function issueToken(tx: Tx, userId: string, purpose: TokenPurpose, payload: Record<string, unknown> = {}): Promise<string> {
  const raw = randomToken(32)
  await tx.query(`UPDATE email_tokens SET consumed_at = now() WHERE user_id = $1 AND purpose = $2 AND consumed_at IS NULL`, [userId, purpose])
  await tx.query(
    `INSERT INTO email_tokens (id, user_id, purpose, token_hash, payload, expires_at) VALUES ($1,$2,$3,$4,$5, now() + ($6 || ' seconds')::interval)`,
    [newId('tok'), userId, purpose, hashToken(raw), JSON.stringify(payload), String(TTL_SECONDS[purpose])],
  )
  return raw
}

/** Atomically consumes a token. 410 when expired, 400 when unknown, 409 when already used. */
export async function consumeToken(tx: Tx, purposes: TokenPurpose[], raw: string): Promise<{ userId: string; purpose: TokenPurpose; payload: any }> {
  const row = await tx.one<{ id: string; user_id: string; purpose: TokenPurpose; payload: any; expires_at: Date; consumed_at: Date | null }>(
    `SELECT id, user_id, purpose, payload, expires_at, consumed_at FROM email_tokens WHERE purpose = ANY($1) AND token_hash = $2 FOR UPDATE`, [purposes, hashToken(raw)])
  if (!row) throw new DomainError('TOKEN_INVALID', 'This link is not valid.')
  if (row.consumed_at) throw new DomainError('TOKEN_USED', 'This link has already been used.')
  if (row.expires_at <= new Date()) throw new DomainError('TOKEN_EXPIRED', 'This link has expired. Request a new one.')
  await tx.query(`UPDATE email_tokens SET consumed_at = now() WHERE id = $1`, [row.id])
  return { userId: row.user_id, purpose: row.purpose, payload: row.payload }
}

/** Six-digit emailed code, hashed with the user id so equal codes for different users never collide. */
export async function issueOtp(tx: Tx, userId: string): Promise<string> {
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
  await tx.query(`UPDATE email_tokens SET consumed_at = now() WHERE user_id = $1 AND purpose = 'otp' AND consumed_at IS NULL`, [userId])
  await tx.query(
    `INSERT INTO email_tokens (id, user_id, purpose, token_hash, expires_at) VALUES ($1,$2,'otp',$3, now() + interval '10 minutes')`,
    [newId('tok'), userId, hashToken(`${userId}:${code}`)],
  )
  return code
}

/** Five attempts per code, then it is dead. */
export async function verifyOtp(tx: Tx, userId: string, code: string): Promise<boolean> {
  const row = await tx.one<{ id: string; token_hash: string; attempts: number }>(
    `SELECT id, token_hash, attempts FROM email_tokens WHERE user_id = $1 AND purpose = 'otp' AND consumed_at IS NULL AND expires_at > now()
      ORDER BY created_at DESC LIMIT 1 FOR UPDATE`, [userId])
  if (!row || row.attempts >= 5) return false
  if (row.token_hash === hashToken(`${userId}:${code.trim()}`)) {
    await tx.query(`UPDATE email_tokens SET consumed_at = now() WHERE id = $1`, [row.id])
    return true
  }
  await tx.query(`UPDATE email_tokens SET attempts = attempts + 1 WHERE id = $1`, [row.id])
  return false
}
