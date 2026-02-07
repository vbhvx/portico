import type { GatewayErrorCode } from '@/core/contract'
import type { SnapshotClient, SnapshotKey, SnapshotRoute } from '@/core/types'
import { constantTimeEqual, hashSecret, parseKey, verifyAccessToken } from '@/lib/keys'
import { scopeGranted } from '@/core/scopes'
import type { CompiledEnv } from './state'

export type AuthResult =
  | { ok: true; client: SnapshotClient | null; keyId: string | null; scopes: string[]; via: 'key' | 'token' | 'none' }
  | { ok: false; code: GatewayErrorCode; clientId?: string; keyId?: string; detail?: Record<string, unknown> }

const DUMMY = 'x'.repeat(64)

/** Pulls the credential from `Authorization: Bearer` or `X-API-Key`. */
export function extractCredential(h: Headers): string | null {
  const a = h.get('authorization')
  if (a) {
    const m = /^Bearer\s+(\S+)$/i.exec(a)
    if (m) return m[1]!
  }
  return h.get('x-api-key')?.trim() || null
}

const keyActive = (k: SnapshotKey, now: number) => !(k.graceUntil && Date.parse(k.graceUntil) <= now)

export function authenticate(env: CompiledEnv, route: SnapshotRoute, headers: Headers, pepper: string, now: number): AuthResult {
  if (route.authMode === 'none') return { ok: true, client: null, keyId: null, scopes: [], via: 'none' }
  const cred = extractCredential(headers)
  if (!cred) return { ok: false, code: 'credential_missing' }
  const isKey = cred.startsWith('pk_live_')
  if (isKey && route.authMode === 'token') return { ok: false, code: 'credential_invalid', detail: { hint: 'this route accepts access tokens only' } }
  if (!isKey && route.authMode === 'key') return { ok: false, code: 'credential_invalid', detail: { hint: 'this route accepts API keys only' } }

  if (isKey) {
    const parsed = parseKey(cred)
    // Unknown and malformed keys cost the same HMAC as real ones, so timing does not reveal which prefixes exist.
    const key = parsed ? env.snapshot.keys[parsed.prefix] : undefined
    const computed = hashSecret(pepper, parsed?.secret ?? 'malformed')
    const match = constantTimeEqual(computed, key?.hash ?? DUMMY)
    if (!parsed) return { ok: false, code: 'credential_invalid' }
    if (!key || !match) {
      if (parsed && env.snapshot.revoked[parsed.prefix]) return { ok: false, code: 'credential_revoked' }
      return { ok: false, code: 'credential_invalid' }
    }
    if (!keyActive(key, now)) return { ok: false, code: 'credential_revoked', clientId: key.clientId, keyId: key.id, detail: { hint: 'rotation grace period ended' } }
    if (key.expiresAt && Date.parse(key.expiresAt) <= now) return { ok: false, code: 'credential_expired', clientId: key.clientId, keyId: key.id }
    const client = env.snapshot.clients[key.clientId]
    if (!client) return { ok: false, code: 'credential_invalid' }
    if (client.status !== 'active') return { ok: false, code: 'client_suspended', clientId: client.id, keyId: key.id }
    return { ok: true, client, keyId: key.id, scopes: client.scopes, via: 'key' }
  }

  const v = verifyAccessToken(env.snapshot.jwt.publicKeyPem, env.snapshot.jwt.kid, cred, Math.floor(now / 1000))
  if (!v.ok) return { ok: false, code: v.reason === 'expired' ? 'credential_expired' : 'credential_invalid' }
  const c = v.claims
  if (c.aud !== env.snapshot.environment.id) return { ok: false, code: 'credential_invalid' }
  const client = env.snapshot.clients[c.sub]
  if (!client) return { ok: false, code: 'credential_invalid' }
  // A token dies with the key it was minted from, so revoking a key does not leave 15 minutes of access behind.
  const entry = env.keyById.get(c.key)
  if (!entry || !keyActive(entry.key, now)) return { ok: false, code: 'credential_revoked', clientId: client.id, keyId: c.key }
  if (client.status !== 'active') return { ok: false, code: 'client_suspended', clientId: client.id, keyId: c.key }
  const granted = c.scope.split(' ').filter(Boolean).filter((s) => scopeGranted(s, client.scopes) || client.scopes.includes('*'))
  return { ok: true, client, keyId: c.key, scopes: granted, via: 'token' }
}
