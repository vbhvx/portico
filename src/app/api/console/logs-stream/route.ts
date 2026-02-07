import { NextRequest } from 'next/server'
import { cookies } from 'next/headers'
import { SESSION_COOKIE } from '@/lib/server/session'
import { getSessionUser } from '@/modules/identity'
import { resolveEnv, resolveWorkspace } from '@/modules/workspaces'
import { can } from '@/modules/workspaces/rbac'
import { latestSeq, tailLogs } from '@/modules/analytics'
import { isDomainError } from '@/lib/errors'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const MAX_PER_TICK = 50
const MAX_STREAM_MS = 5 * 60_000

/**
 * Server-sent events: new request records for one environment, about once a second. Resumes from Last-Event-ID.
 * Above 50 records per tick the stream is sampled and says so with a `sampling` event. Closes after 5 minutes; EventSource reconnects.
 */
export async function GET(req: NextRequest) {
  const auth = await getSessionUser((await cookies()).get(SESSION_COOKIE())?.value)
  if (!auth || auth.session.mfaPending) return new Response('unauthorized', { status: 401 })
  let ctx
  try { ctx = await resolveEnv(await resolveWorkspace({ id: auth.user.id, displayName: auth.user.displayName }, req.nextUrl.searchParams.get('ws') ?? ''), req.nextUrl.searchParams.get('env') ?? '') } catch (e) {
    if (isDomainError(e)) return new Response('not found', { status: 404 })
    throw e
  }
  if (!can(ctx.role, 'logs.read')) return new Response('forbidden', { status: 403 })
  const q = req.nextUrl.searchParams
  const decision = q.get('decision'), reason = q.get('reason'), client = q.get('client'), route = q.get('route')
  let seq = Number(req.headers.get('last-event-id') ?? q.get('after') ?? NaN)
  if (!Number.isFinite(seq)) seq = await latestSeq(ctx.env.id)
  const started = Date.now()
  const enc = new TextEncoder()

  const stream = new ReadableStream({
    async start(controller) {
      const send = (s: string) => { try { controller.enqueue(enc.encode(s)) } catch {} }
      send('retry: 2000\n\n')
      let closed = false
      req.signal.addEventListener('abort', () => { closed = true })
      let idle = 0
      while (!closed && Date.now() - started < MAX_STREAM_MS) {
        try {
          const { rows, lastSeq } = await tailLogs(ctx.env.id, seq, 500)
          seq = lastSeq
          const matching = rows.filter((r) => (!decision || r.decision === decision) && (!reason || r.reason === reason) && (!client || r.clientId === client) && (!route || r.routeId === route))
          const shown = matching.slice(-MAX_PER_TICK)
          if (matching.length > shown.length) send(`event: sampling\ndata: ${JSON.stringify({ skipped: matching.length - shown.length })}\n\n`)
          for (const r of shown) send(`id: ${r.seq}\ndata: ${JSON.stringify({ id: r.id, ts: r.ts, method: r.method, path: r.pathTemplate, status: r.status, decision: r.decision, reason: r.reason, client: r.clientName, route: r.routeName, ms: r.latencyMs })}\n\n`)
          if (!rows.length && ++idle % 15 === 0) send(': keep-alive\n\n')
        } catch { send('event: problem\ndata: {}\n\n') }
        await new Promise((r) => setTimeout(r, 1000))
      }
      try { controller.close() } catch {}
    },
  })
  return new Response(stream, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store, no-transform', connection: 'keep-alive', 'x-accel-buffering': 'no' } })
}
