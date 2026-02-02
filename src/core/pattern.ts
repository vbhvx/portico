/**
 * Route path grammar, shared by the console validator, the gateway router and the Explore demo.
 *   /v1/orders          literal segments
 *   /v1/orders/{id}     {name} matches exactly one segment
 *   /v1/orders/*        a trailing * matches zero or more further segments
 * Specificity: literal beats {param} beats *, compared segment by segment from the left.
 */
export type Segment = { kind: 'lit'; value: string } | { kind: 'param'; name: string } | { kind: 'wild' }

export class PatternError extends Error {}

const LIT = /^[A-Za-z0-9._~-]+$/
const PARAM = /^\{([a-z][a-z0-9_]{0,31})\}$/

export function parsePattern(pattern: string): Segment[] {
  if (!pattern.startsWith('/')) throw new PatternError('Path must start with /')
  if (pattern.length > 512) throw new PatternError('Path is too long')
  const parts = pattern.split('/').slice(1)
  if (parts.length > 1 && parts[parts.length - 1] === '') parts.pop() // one trailing slash is allowed
  if (parts.length === 1 && parts[0] === '') return []
  const out: Segment[] = []
  const names = new Set<string>()
  parts.forEach((p, i) => {
    if (p === '') throw new PatternError('Empty path segment (double slash)')
    if (p === '*') {
      if (i !== parts.length - 1) throw new PatternError('* is only allowed as the last segment')
      out.push({ kind: 'wild' })
      return
    }
    const m = PARAM.exec(p)
    if (m) {
      if (names.has(m[1]!)) throw new PatternError(`Parameter {${m[1]}} is used twice`)
      names.add(m[1]!)
      out.push({ kind: 'param', name: m[1]! })
      return
    }
    if (!LIT.test(p)) throw new PatternError(`Invalid segment "${p}"`)
    out.push({ kind: 'lit', value: p })
  })
  return out
}

/** Two patterns are ambiguous when they have identical shape (parameter names do not matter). */
export const canonicalPattern = (pattern: string) =>
  '/' + parsePattern(pattern).map((s) => (s.kind === 'lit' ? s.value : s.kind === 'param' ? '{}' : '*')).join('/')

export interface RouteLike {
  host: string | null
  pathPattern: string
  methods: string[]
}

export const methodsOverlap = (a: string[], b: string[]) => a.some((m) => b.includes(m))

export function routesConflict(a: RouteLike, b: RouteLike): boolean {
  return (a.host ?? '') === (b.host ?? '') && methodsOverlap(a.methods, b.methods) && canonicalPattern(a.pathPattern) === canonicalPattern(b.pathPattern)
}

/** Lowercase, decode-safe normalisation. Returns null for paths the gateway refuses (dot segments, double slashes, encoded traversal). */
export function normalizePath(raw: string): string | null {
  if (!raw.startsWith('/') || raw.length > 8192) return null
  if (/%2e|%2f|%5c|\\/i.test(raw)) return null
  if (raw.includes('//')) return null
  const segs = raw.split('/')
  if (segs.some((s) => s === '.' || s === '..')) return null
  return raw.length > 1 && raw.endsWith('/') ? raw.slice(0, -1) : raw
}
