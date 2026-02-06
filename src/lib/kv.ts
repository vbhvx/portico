/**
 * Ephemeral in-process key-value used for control-plane rate limits and TOTP replay guards.
 * Single process only. A multi-instance deployment would swap this for Redis behind the same shape.
 */
const m = new Map<string, { v: string; exp: number | null }>()

function live(key: string) {
  const e = m.get(key)
  if (!e) return undefined
  if (e.exp !== null && e.exp <= Date.now()) { m.delete(key); return undefined }
  return e
}

export const kv = {
  get: (key: string): string | null => live(key)?.v ?? null,
  set(key: string, value: string, ttlSeconds?: number) { m.set(key, { v: value, exp: ttlSeconds ? Date.now() + ttlSeconds * 1000 : null }) },
  incr(key: string, ttlSeconds?: number): number {
    const e = live(key)
    const n = (e ? Number(e.v) : 0) + 1
    m.set(key, { v: String(n), exp: e ? e.exp : ttlSeconds ? Date.now() + ttlSeconds * 1000 : null })
    return n
  },
  reset() { m.clear() },
}
