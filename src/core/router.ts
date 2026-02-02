import { parsePattern, type Segment } from './pattern'

export interface RouterRoute {
  id: string
  host: string | null
  pathPattern: string
  methods: string[]
}

interface Leaf<R> { route: R; methods: Set<string> }
interface Node<R> {
  lit: Map<string, Node<R>>
  param: Node<R> | null
  leaves: Leaf<R>[]
  wild: Leaf<R>[]
}

const node = <R>(): Node<R> => ({ lit: new Map(), param: null, leaves: [], wild: [] })

export interface Match<R> { route: R; params: Record<string, string> }

/** Segment tree per host. Matching is O(path length) and prefers literal > {param} > * at every segment. */
export class Router<R extends RouterRoute> {
  private hosts = new Map<string, Node<R>>()

  constructor(routes: R[]) {
    for (const r of routes) this.add(r)
  }

  private add(route: R) {
    const segs: Segment[] = parsePattern(route.pathPattern)
    const key = (route.host ?? '').toLowerCase()
    let cur = this.hosts.get(key)
    if (!cur) this.hosts.set(key, (cur = node<R>()))
    const leaf: Leaf<R> = { route, methods: new Set(route.methods.map((m) => m.toUpperCase())) }
    for (const s of segs) {
      if (s.kind === 'wild') { cur.wild.push(leaf); return }
      if (s.kind === 'lit') {
        let n = cur.lit.get(s.value)
        if (!n) cur.lit.set(s.value, (n = node<R>()))
        cur = n
      } else {
        cur = cur.param ??= node<R>()
      }
    }
    cur.leaves.push(leaf)
  }

  match(host: string | null, method: string, path: string): Match<R> | null {
    const segs = path === '/' ? [] : path.slice(1).split('/')
    const m = method.toUpperCase()
    const h = (host ?? '').toLowerCase()
    return (h && this.hosts.has(h) ? this.walk(this.hosts.get(h)!, segs, 0, m, []) : null) ?? (this.hosts.has('') ? this.walk(this.hosts.get('')!, segs, 0, m, []) : null)
  }

  private walk(n: Node<R>, segs: string[], i: number, method: string, names: string[]): Match<R> | null {
    if (i === segs.length) {
      const leaf = n.leaves.find((l) => l.methods.has(method)) ?? n.wild.find((l) => l.methods.has(method))
      return leaf ? { route: leaf.route, params: {} } : null
    }
    const seg = segs[i]!
    const lit = n.lit.get(seg)
    if (lit) { const r = this.walk(lit, segs, i + 1, method, names); if (r) return r }
    if (n.param) { const r = this.walk(n.param, segs, i + 1, method, names); if (r) return r }
    const w = n.wild.find((l) => l.methods.has(method))
    return w ? { route: w.route, params: {} } : null
  }
}
