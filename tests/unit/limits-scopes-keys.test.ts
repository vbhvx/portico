import { describe, expect, it } from 'vitest'
import { evaluate, effectiveRule, peekBucket, quotaWindow, type Rule } from '@/core/limits'
import { missingScopes, scopeGranted } from '@/core/scopes'
import { generateKey, generateSigningKeyPair, hashSecret, parseKey, signAccessToken, verifyAccessToken } from '@/lib/keys'
import { MemoryCounterStore } from '@/gateway/counters'
import { CircuitBreaker } from '@/gateway/breaker'
import { EventEmitter } from '@/gateway/events'
import { isBlockedAddress, assertSafeUpstreamUrl } from '@/gateway/ssrf'
import { upstreamUrl, cleanRequestHeaders } from '@/gateway/proxy'
import { canonicalJson } from '@/core/canonical'

const rule = (over: Partial<Rule>): Rule => ({ key: 'k', source: 'client', limit: 10, windowSeconds: 60, ...over })

describe('effective limit', () => {
  it('picks the lowest rate and breaks ties with the shorter window', () => {
    const plan = rule({ source: 'plan', limit: 600, windowSeconds: 60 })
    const client = rule({ source: 'client', limit: 100, windowSeconds: 60 })
    const route = rule({ source: 'route', limit: 5, windowSeconds: 1 })
    expect(effectiveRule([plan, client, route])?.source).toBe('client')
    expect(effectiveRule([client, route])?.source).toBe('client')
    expect(effectiveRule([rule({ limit: 60, windowSeconds: 60, source: 'client' }), rule({ limit: 1, windowSeconds: 1, source: 'route' })])?.source).toBe('route')
    expect(effectiveRule([])).toBeNull()
  })
})

describe('token bucket', () => {
  it('refills over time and reports Retry-After', () => {
    const r = rule({ limit: 2, windowSeconds: 1 })
    const empty = evaluate(peekBucket({ tokens: 0, ts: 1000 }, r, 1000).tokens, r)
    expect(empty.ok).toBe(false)
    expect(empty.retryAfterSeconds).toBe(1)
    expect(evaluate(peekBucket({ tokens: 0, ts: 1000 }, r, 1500).tokens, r).ok).toBe(true)
    expect(peekBucket({ tokens: 0, ts: 0 }, r, 60_000).tokens).toBe(2) // capped at capacity
  })
  it('computes UTC calendar windows', () => {
    const w = quotaWindow('month', Date.UTC(2026, 11, 25, 10))
    expect(new Date(w.start).toISOString()).toBe('2026-12-01T00:00:00.000Z')
    expect(new Date(w.end).toISOString()).toBe('2027-01-01T00:00:00.000Z')
  })
})

describe('counter store', () => {
  it('denies without consuming when any rule denies, and enforces the strictest rule', async () => {
    const s = new MemoryCounterStore()
    const loose = rule({ key: 'plan', source: 'plan', limit: 1000 })
    const tight = rule({ key: 'pair', source: 'client_route', limit: 2, windowSeconds: 60 })
    const t = 1_000_000
    expect((await s.take([loose, tight], [], t)).ok).toBe(true)
    const second = await s.take([loose, tight], [], t)
    expect(second.ok && second.remaining).toBe(0)
    const third = await s.take([loose, tight], [], t)
    expect(third.ok).toBe(false)
    if (!third.ok) { expect(third.reason).toBe('rate_limited'); expect(third.source).toBe('client_route'); expect(third.retryAfterSeconds).toBeGreaterThan(0) }
    // the loose bucket was not charged for the denied call
    expect((await s.take([loose], [], t)).ok).toBe(true)
  })
  it('counts quotas per calendar window', async () => {
    const s = new MemoryCounterStore()
    const q = { key: 'qc:c1', period: 'day' as const, max: 2, source: 'client' }
    const t = Date.UTC(2026, 0, 1, 12)
    await s.take([], [q], t); await s.take([], [q], t)
    const d = await s.take([], [q], t)
    expect(d.ok).toBe(false)
    if (!d.ok) expect(d.reason).toBe('quota_exceeded')
    expect((await s.take([], [q], t + 86_400_000)).ok).toBe(true)
    expect(s.quotaUsed('qc:c1', 'day', t + 86_400_000)).toBe(1)
  })
  it('never lets concurrent callers exceed the limit', async () => {
    const s = new MemoryCounterStore()
    const r = rule({ key: 'x', limit: 50, windowSeconds: 3600 })
    const out = await Promise.all(Array.from({ length: 200 }, () => s.take([r], [], 5000)))
    expect(out.filter((o) => o.ok)).toHaveLength(50)
  })
})

describe('scopes', () => {
  it('supports exact, namespace and global grants', () => {
    expect(scopeGranted('orders:read', ['orders:read'])).toBe(true)
    expect(scopeGranted('orders:read', ['orders:*'])).toBe(true)
    expect(scopeGranted('orders:read', ['*'])).toBe(true)
    expect(scopeGranted('orders:read', ['orders:write'])).toBe(false)
    expect(scopeGranted('ordersx:read', ['orders:*'])).toBe(false)
    expect(missingScopes(['a:r', 'b:r'], ['a:*'])).toEqual(['b:r'])
  })
})

describe('credentials', () => {
  it('generates keys that parse and hash with the pepper', () => {
    const k = generateKey()
    expect(k.plaintext).toMatch(/^pk_live_[0-9A-Za-z]{8}_[0-9A-Za-z]{32}$/)
    const p = parseKey(k.plaintext)!
    expect(p.prefix).toBe(k.prefix)
    expect(hashSecret('pepper-a', p.secret)).not.toBe(hashSecret('pepper-b', p.secret))
    expect(parseKey('pk_live_short')).toBeNull()
  })
  it('signs and verifies EdDSA tokens; rejects tampering, wrong kid, expiry and alg=none', () => {
    const { privatePem, publicPem } = generateSigningKeyPair()
    const now = 1_800_000_000
    const claims = { iss: 'portico', sub: 'cl_1', aud: 'env_1', scope: 'a:r', jti: 'j', key: 'key_1', iat: now, exp: now + 900 }
    const tok = signAccessToken(privatePem, 'kid1', claims)
    expect(verifyAccessToken(publicPem, 'kid1', tok, now).ok).toBe(true)
    expect(verifyAccessToken(publicPem, 'kid2', tok, now).ok).toBe(false)
    expect(verifyAccessToken(publicPem, 'kid1', tok, now + 900 + 31)).toEqual({ ok: false, reason: 'expired' })
    expect(verifyAccessToken(publicPem, 'kid1', tok, now + 900 + 10).ok).toBe(true) // 30 s leeway
    const [h, b, s] = tok.split('.')
    const forged = Buffer.from(JSON.stringify({ ...claims, sub: 'cl_2' })).toString('base64url')
    expect(verifyAccessToken(publicPem, 'kid1', `${h}.${forged}.${s}`, now).ok).toBe(false)
    const none = Buffer.from(JSON.stringify({ alg: 'none', kid: 'kid1' })).toString('base64url')
    expect(verifyAccessToken(publicPem, 'kid1', `${none}.${b}.`, now).ok).toBe(false)
  })
})

describe('gateway parts', () => {
  it('opens the breaker after 5 failures and half-opens after the cooldown', () => {
    const b = new CircuitBreaker()
    for (let i = 0; i < 5; i++) b.failure(1000)
    expect(b.allow(2000)).toBe(false)
    expect(b.state(17_000)).toBe('half_open')
    expect([b.allow(17_000), b.allow(17_000), b.allow(17_000), b.allow(17_000)]).toEqual([true, true, true, false])
    b.success()
    expect(b.allow(17_001)).toBe(true)
  })
  it('drops the oldest events when the buffer is full and retries failed batches', async () => {
    const got: number[] = []
    let fail = true
    const e = new EventEmitter(async (b) => { if (fail) throw new Error('down'); got.push(b.length) }, { capacity: 3, batchSize: 100 })
    for (let i = 0; i < 5; i++) e.emit({ id: String(i) } as any)
    expect(e.dropped).toBe(2)
    await e.flush()
    expect(e.pending).toBe(3)
    fail = false
    await e.flush()
    expect(got).toEqual([3])
  })
  it('blocks private, loopback, link-local and metadata addresses', async () => {
    for (const a of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '::1', 'fd00::1', '::ffff:127.0.0.1', '100.64.0.1']) expect(isBlockedAddress(a), a).toBe(true)
    for (const a of ['8.8.8.8', '93.184.216.34', '2606:4700:4700::1111']) expect(isBlockedAddress(a), a).toBe(false)
    await expect(assertSafeUpstreamUrl('http://169.254.169.254/latest', false)).rejects.toThrow()
    await expect(assertSafeUpstreamUrl('http://localhost:3000', false)).rejects.toThrow()
    await expect(assertSafeUpstreamUrl('ftp://example.com', false)).rejects.toThrow()
    await expect(assertSafeUpstreamUrl('http://user:pw@8.8.8.8', false)).rejects.toThrow()
    await expect(assertSafeUpstreamUrl('http://8.8.8.8/base', false)).resolves.toBeInstanceOf(URL)
    await expect(assertSafeUpstreamUrl('http://127.0.0.1:9', true)).resolves.toBeInstanceOf(URL)
  })
  it('builds upstream URLs with strip-prefix and keeps the query', () => {
    expect(upstreamUrl('http://u/base', '/v1/orders/1', '?a=1', '/v1').toString()).toBe('http://u/base/orders/1?a=1')
    expect(upstreamUrl('http://u', '/v1', '', '/v1').toString()).toBe('http://u/')
    expect(upstreamUrl('http://u/', '/v1/x', '', null).toString()).toBe('http://u/v1/x')
  })
  it('strips credentials and spoofable headers before forwarding', () => {
    const h = cleanRequestHeaders(new Headers({ authorization: 'Bearer x', 'x-api-key': 'k', 'x-portico-client': 'spoof', 'x-forwarded-for': '1.1.1.1', connection: 'x-secret', 'x-secret': 'y', accept: 'a/b' }), false)
    expect([...h.keys()].sort()).toEqual(['accept', 'accept-encoding'])
    expect(cleanRequestHeaders(new Headers({ authorization: 'Bearer x' }), true).get('authorization')).toBe('Bearer x')
  })
  it('canonicalises JSON key order', () => {
    expect(canonicalJson({ b: 1, a: { d: [2, { z: 1, y: 2 }], c: undefined } })).toBe('{"a":{"d":[2,{"y":2,"z":1}]},"b":1}')
  })
})
