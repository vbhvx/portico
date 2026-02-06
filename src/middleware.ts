import { NextResponse, type NextRequest } from 'next/server'

const dev = process.env.NODE_ENV !== 'production'
const PROTECTED = [/^\/app(\/|$)/, /^\/onboarding(\/|$)/]

/**
 * Edge middleware does only cheap, DB-free work: a request id and a session-cookie presence redirect.
 * It never makes an authorization decision; real checks run in the Node runtime on every page and action.
 */
export function middleware(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') ?? crypto.randomUUID()
  const sessionName = dev ? 'portico_sid' : '__Host-portico_sid'
  const { pathname, search } = req.nextUrl
  if (PROTECTED.some((r) => r.test(pathname)) && !req.cookies.get(sessionName)) {
    const url = req.nextUrl.clone()
    url.pathname = '/login'
    url.search = `?next=${encodeURIComponent(pathname + search)}`
    return NextResponse.redirect(url)
  }
  const headers = new Headers(req.headers)
  headers.set('x-request-id', requestId)
  headers.set('x-pathname', pathname + search)
  const res = NextResponse.next({ request: { headers } })
  res.headers.set('x-request-id', requestId)
  return res
}

export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico|api/).*)'] }
