import { hash, verify } from '@node-rs/argon2'
import { DomainError } from '@/lib/errors'

// Argon2id: 19 MiB, t=2, p=1 (OWASP minimum). A server-side pepper is not applied; the hash embeds a per-user salt.
const OPTS = { memoryCost: 19456, timeCost: 2, parallelism: 1, algorithm: 2 as const }

export const hashPassword = (pw: string) => hash(pw, OPTS)

let dummy: Promise<string> | null = null

/** Verifies against a dummy hash when the account has none so timing does not reveal which emails exist. */
export async function verifyPassword(stored: string | null, pw: string): Promise<boolean> {
  dummy ??= hashPassword('portico-dummy-password')
  const target = stored ?? (await dummy)
  try { return (await verify(target, pw)) && stored !== null } catch { return false }
}

export const needsRehash = (stored: string) => !stored.includes(`m=${OPTS.memoryCost},t=${OPTS.timeCost},p=${OPTS.parallelism}`)

export function assertPasswordPolicy(pw: string) {
  if (pw.length < 8) throw new DomainError('VALIDATION', 'Use at least 8 characters.', { field: 'password' })
  if (pw.length > 128) throw new DomainError('VALIDATION', 'Use at most 128 characters.', { field: 'password' })
}
