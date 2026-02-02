/** Scopes are plain strings like `orders:read`; `*` grants everything and `orders:*` grants a namespace. */
export function scopeGranted(required: string, has: string[]): boolean {
  return has.some((h) => h === '*' || h === required || (h.endsWith(':*') && required.startsWith(h.slice(0, -1))))
}

export const missingScopes = (required: string[], has: string[]) => required.filter((r) => !scopeGranted(r, has))

export const SCOPE_RE = /^(\*|[a-z][a-z0-9_-]{0,31}:(\*|[a-z][a-z0-9_.-]{0,31}))$/
