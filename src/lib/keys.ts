import { createHmac, randomBytes, timingSafeEqual, createPrivateKey, createPublicKey, generateKeyPairSync, sign as edSign, verify as edVerify } from 'node:crypto'

/**
 * Credential primitives shared by the console (issue) and the gateway (verify). No environment access here:
 * callers pass the pepper, so the gateway process and the console can each load their own configuration.
 *
 * API key: pk_live_<8-char prefix>_<32-char base62 secret>. Only the prefix and HMAC-SHA256(pepper, secret) are stored.
 */
const BASE62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'

export function randomBase62(len: number): string {
  let out = ''
  while (out.length < len) {
    for (const b of randomBytes(len * 2)) {
      if (b < 248 && out.length < len) out += BASE62[b % 62] // 248 = 62 * 4, rejection sampling avoids modulo bias
    }
  }
  return out
}

export const KEY_RE = /^pk_live_([0-9A-Za-z]{8})_([0-9A-Za-z]{32})$/

export function generateKey() {
  const prefix = randomBase62(8)
  const secret = randomBase62(32)
  return { plaintext: `pk_live_${prefix}_${secret}`, prefix, secret, last4: secret.slice(-4) }
}

export function parseKey(raw: string): { prefix: string; secret: string } | null {
  const m = KEY_RE.exec(raw)
  return m ? { prefix: m[1]!, secret: m[2]! } : null
}

export const hashSecret = (pepper: string, secret: string) => createHmac('sha256', pepper).update(secret).digest('hex')

export function constantTimeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a)
  const bb = Buffer.from(b)
  return ab.length === bb.length && timingSafeEqual(ab, bb)
}

/** Management token: pmt_<8 prefix>_<32 secret>. */
export function generateManagementToken() {
  const prefix = randomBase62(8)
  const secret = randomBase62(32)
  return { plaintext: `pmt_${prefix}_${secret}`, prefix, secret, last4: secret.slice(-4) }
}
export const parseManagementToken = (raw: string) => {
  const m = /^pmt_([0-9A-Za-z]{8})_([0-9A-Za-z]{32})$/.exec(raw)
  return m ? { prefix: m[1]!, secret: m[2]! } : null
}

// ---------------------------------------------------------------- access tokens (EdDSA JWT)
export function generateSigningKeyPair() {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  return {
    privatePem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    publicPem: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
  }
}

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url')

export interface AccessTokenClaims {
  iss: string
  sub: string
  aud: string
  scope: string
  jti: string
  /** The key that was exchanged, so revoking the key also stops its tokens. */
  key: string
  iat: number
  exp: number
}

export function signAccessToken(privatePem: string, kid: string, claims: AccessTokenClaims): string {
  const head = b64({ alg: 'EdDSA', typ: 'JWT', kid })
  const body = b64(claims)
  const sig = edSign(null, Buffer.from(`${head}.${body}`), createPrivateKey(privatePem)).toString('base64url')
  return `${head}.${body}.${sig}`
}

export type TokenCheck = { ok: true; claims: AccessTokenClaims } | { ok: false; reason: 'invalid' | 'expired' }

/** Only EdDSA is accepted; `alg` from the token is never trusted to pick the algorithm (blocks alg=none and key confusion). */
export function verifyAccessToken(publicPem: string, expectedKid: string, token: string, nowSeconds = Math.floor(Date.now() / 1000), leewaySeconds = 30): TokenCheck {
  const parts = token.split('.')
  if (parts.length !== 3) return { ok: false, reason: 'invalid' }
  try {
    const head = JSON.parse(Buffer.from(parts[0]!, 'base64url').toString())
    if (head.alg !== 'EdDSA' || head.kid !== expectedKid) return { ok: false, reason: 'invalid' }
    const good = edVerify(null, Buffer.from(`${parts[0]}.${parts[1]}`), createPublicKey(publicPem), Buffer.from(parts[2]!, 'base64url'))
    if (!good) return { ok: false, reason: 'invalid' }
    const claims = JSON.parse(Buffer.from(parts[1]!, 'base64url').toString()) as AccessTokenClaims
    if (typeof claims.exp !== 'number' || typeof claims.sub !== 'string') return { ok: false, reason: 'invalid' }
    if (claims.exp + leewaySeconds < nowSeconds) return { ok: false, reason: 'expired' }
    return { ok: true, claims }
  } catch {
    return { ok: false, reason: 'invalid' }
  }
}
