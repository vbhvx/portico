import { env as appEnv } from '@/lib/env'
import { DomainError } from '@/lib/errors'
import { assertCan } from '@/modules/workspaces/rbac'
import type { EnvCtx } from '@/modules/workspaces'

export interface TestResult {
  reachable: boolean
  url: string
  status: number | null
  durationMs: number
  requestId: string | null
  headers: Record<string, string>
  body: string | null
  error?: string
}

const SHOWN = ['content-type', 'x-request-id', 'retry-after', 'x-ratelimit-limit', 'x-ratelimit-remaining', 'x-ratelimit-reset', 'www-authenticate', 'x-upstream']

/** The in-console tester. The request goes to the real gateway process, so it is limited, logged and counted like any client call. */
export async function sendTest(ctx: EnvCtx, input: { method: string; path: string; credential?: string | null; body?: string | null }): Promise<TestResult> {
  assertCan(ctx, 'tester.use')
  const method = input.method.toUpperCase()
  if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'].includes(method)) throw new DomainError('VALIDATION', 'Pick a method.', { field: 'method' })
  const path = input.path.trim()
  if (!path.startsWith('/') || /[\r\n\s]/.test(path) || path.length > 2000) throw new DomainError('VALIDATION', 'Path must start with / and contain no spaces.', { field: 'path' })
  const url = `${appEnv().GATEWAY_URL.replace(/\/$/, '')}/w/${ctx.workspace.slug}/${ctx.env.name}${path}`
  const headers: Record<string, string> = { 'user-agent': 'portico-console-tester/1', accept: 'application/json' }
  if (input.credential?.trim()) headers.authorization = `Bearer ${input.credential.trim().replace(/^Bearer\s+/i, '')}`
  const hasBody = !['GET', 'HEAD'].includes(method) && !!input.body
  if (hasBody) headers['content-type'] = 'application/json'
  const t0 = performance.now()
  try {
    const res = await fetch(url, { method, headers, body: hasBody ? input.body! : undefined, redirect: 'manual', signal: AbortSignal.timeout(10_000) })
    const text = method === 'HEAD' ? '' : (await res.text()).slice(0, 4000)
    return {
      reachable: true, url, status: res.status, durationMs: Math.round(performance.now() - t0), requestId: res.headers.get('x-request-id'),
      headers: Object.fromEntries(SHOWN.flatMap((h) => (res.headers.get(h) ? [[h, res.headers.get(h)!]] : []))), body: text,
    }
  } catch (e) {
    return { reachable: false, url, status: null, durationMs: Math.round(performance.now() - t0), requestId: null, headers: {}, body: null, error: `Could not reach the gateway at ${appEnv().GATEWAY_URL}. Is it running? (${(e as Error).name})` }
  }
}
