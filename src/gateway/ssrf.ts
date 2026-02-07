import { isIP } from 'node:net'
import dns from 'node:dns'

/** True for addresses an upstream must never resolve to unless the deployment explicitly allows private upstreams. */
export function isBlockedAddress(addr: string): boolean {
  const v = isIP(addr)
  if (v === 4) {
    const [a, b] = addr.split('.').map(Number) as [number, number]
    return (
      a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224
    )
  }
  if (v === 6) {
    const x = addr.toLowerCase()
    if (x === '::1' || x === '::') return true
    if (x.startsWith('fe80') || x.startsWith('fc') || x.startsWith('fd') || x.startsWith('ff')) return true
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(x)
    return mapped ? isBlockedAddress(mapped[1]!) : false
  }
  return true
}

/** Used when saving an upstream: scheme, credentials and every resolved address are checked. */
export async function assertSafeUpstreamUrl(raw: string, allowPrivate: boolean): Promise<URL> {
  let u: URL
  try { u = new URL(raw) } catch { throw new Error('Enter a full URL such as https://api.example.com') }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('Only http and https upstreams are supported.')
  if (u.username || u.password) throw new Error('Do not put credentials in the URL.')
  if (u.search || u.hash) throw new Error('The base URL cannot include a query string or fragment.')
  if (allowPrivate) return u
  const host = u.hostname.replace(/^\[|\]$/g, '')
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal')) throw new Error('That host is not allowed: it points at a private address.')
  const addrs = isIP(host) ? [host] : (await dns.promises.lookup(host, { all: true }).catch(() => { throw new Error('That host name does not resolve.') })).map((a) => a.address)
  if (addrs.some(isBlockedAddress)) throw new Error('That host resolves to a private, loopback or link-local address, which is not allowed.')
  return u
}

/** A dns lookup for the connection pool that re-checks every resolved address at dial time (defeats DNS rebinding). */
export function guardedLookup(allowPrivate: boolean) {
  return (hostname: string, options: any, callback: any) => {
    dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
      if (err) return callback(err)
      const list = addresses as unknown as dns.LookupAddress[]
      if (!allowPrivate && list.some((a) => isBlockedAddress(a.address))) {
        return callback(Object.assign(new Error('upstream address is not allowed'), { code: 'PORTICO_BLOCKED_ADDRESS' }))
      }
      if (options?.all) return callback(null, list)
      callback(null, list[0]!.address, list[0]!.family)
    })
  }
}
