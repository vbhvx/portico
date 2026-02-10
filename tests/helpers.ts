import http from 'node:http'
import { randomBytes } from 'node:crypto'
import { buildGateway } from '@/gateway'
import { read, tx } from '@/lib/db'
import { kv } from '@/lib/kv'
import { ingestEvents } from '@/modules/analytics'
import { snapshotsSince } from '@/modules/config/sync'
import { getUserById, signup, verifyEmail } from '@/modules/identity'
import { createWorkspace, resolveEnv, resolveWorkspace, type EnvCtx, type WsCtx } from '@/modules/workspaces'
import type { GatewayEvent } from '@/core/types'

export const uniq = (p = 'x') => `${p}${randomBytes(4).toString('hex')}`

/** The most recent dev-outbox link for an address (what a person would click). */
export async function lastMailLink(to: string, subjectIncludes = ''): Promise<string> {
  const rows = await read((t) => t.rows(`SELECT link, subject FROM dev_mail WHERE to_email = $1 ORDER BY created_at DESC, id DESC`, [to.toLowerCase()]))
  const r = rows.find((x) => x.link && x.subject.includes(subjectIncludes))
  if (!r) throw new Error(`no mail with link for ${to}`)
  return r.link as string
}
export const tokenFromLink = (link: string) => { const u = new URL(link); return u.searchParams.get('token') ?? decodeURIComponent(u.pathname.split('/').pop()!) }

export async function lastOtp(to: string): Promise<string> {
  const r = await read((t) => t.one<{ subject: string }>(`SELECT subject FROM dev_mail WHERE to_email = $1 AND subject LIKE 'Your Portico code:%' ORDER BY created_at DESC, id DESC LIMIT 1`, [to.toLowerCase()]))
  return /: (\d{6})/.exec(r!.subject)![1]!
}

export async function makeUser(opts: { verified?: boolean; name?: string; password?: string } = {}) {
  kv.reset()
  const email = `${uniq('u')}@example.test`
  const password = opts.password ?? 'correct horse battery'
  const { userId, sessionToken } = await signup({ email, password, displayName: opts.name ?? 'Test User' }, {})
  if (opts.verified !== false) await verifyEmail(tokenFromLink(await lastMailLink(email, 'Confirm')))
  return { id: userId, email, password, sessionToken, user: (await getUserById(userId))! }
}

export async function makeWorkspace(owner = { id: '' as string, displayName: 'Owner' }, planId = 'free') {
  const slug = uniq('ws')
  await createWorkspace(owner.id, { name: `Acme ${slug}`, slug, planId })
  const ws = await resolveWorkspace({ id: owner.id, displayName: owner.displayName }, slug)
  return { slug, ws, prod: await resolveEnv(ws, 'production'), staging: await resolveEnv(ws, 'staging') }
}

export async function memberCtx(userId: string, name: string, slug: string, env: 'production' | 'staging'): Promise<EnvCtx> {
  const ws: WsCtx = await resolveWorkspace({ id: userId, displayName: name }, slug)
  return resolveEnv(ws, env)
}

export interface Upstream { url: string; hits: { method: string; url: string; headers: http.IncomingHttpHeaders; body: string }[]; close(): Promise<void>; status: number; delayMs: number }

/** A real HTTP upstream on a random port that records what the gateway forwarded. */
export async function startUpstream(): Promise<Upstream> {
  const hits: Upstream['hits'] = []
  const state = { status: 200, delayMs: 0 }
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => {
      hits.push({ method: req.method!, url: req.url!, headers: req.headers, body: Buffer.concat(chunks).toString() })
      setTimeout(() => {
        res.writeHead(state.status, { 'content-type': 'application/json', 'x-upstream': 'yes' })
        res.end(JSON.stringify({ ok: true, path: req.url }))
      }, state.delayMs)
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const port = (server.address() as any).port
  return {
    url: `http://127.0.0.1:${port}`, hits,
    get status() { return state.status }, set status(v) { state.status = v },
    get delayMs() { return state.delayMs }, set delayMs(v) { state.delayMs = v },
    close: () => new Promise((r) => { server.closeAllConnections(); server.close(() => r()) }),
  }
}

/** An in-process gateway wired to the real database: snapshots come from config_versions, events go through ingest. */
export function testGateway(opts: { now?: () => number; maxInflight?: number } = {}) {
  const emitted: GatewayEvent[] = []
  const g = buildGateway({
    snapshotSigningSecret: process.env.SNAPSHOT_SIGNING_SECRET!, keyPepper: process.env.KEY_PEPPER!, allowPrivateUpstreams: true,
    sink: async (events) => { emitted.push(...events); await ingestEvents(events) }, now: opts.now, maxInflight: opts.maxInflight,
  })
  let cursor = 0
  return {
    ...g, emitted,
    /** Pull and apply whatever changed, like the sync loop does. */
    async sync() { const r = await snapshotsSince(cursor); cursor = r.cursor; return r.items.map((i) => g.state.apply(i)) },
    async call(slug: string, env: string, path: string, init: RequestInit & { headers?: Record<string, string> } = {}) {
      const res = await g.gw.handle(new Request(`http://gw.test/w/${slug}/${env}${path}`, init as RequestInit), '203.0.113.9')
      return { res, json: async () => (res.headers.get('content-type')?.includes('json') ? res.json() : null) }
    },
    async flush() { await g.emitter.flush() },
  }
}

export const sql = tx
