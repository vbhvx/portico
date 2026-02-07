import { newId } from '@/lib/ids'
import { read, tx as run } from '@/lib/db'
import { DomainError } from '@/lib/errors'
import { enforceRateLimit } from '@/lib/rate-limit'

export interface ThreadRow { id: string; subject: string; category: string; status: 'open' | 'closed'; workspaceId: string | null; createdAt: Date; updatedAt: Date; messageCount: number; lastBody: string | null }
export interface MessageRow { id: string; author: 'user' | 'support'; body: string; createdAt: Date }

export const CATEGORIES = ['question', 'bug', 'billing', 'security', 'feature'] as const

const AUTO_REPLY = 'Thanks for writing in. This is an automated acknowledgement from the simulated support desk: no person reads this inbox in this build. In a deployment, your message would reach the support team and replies would appear here.'

export async function createThread(userId: string, input: { subject: string; body: string; category?: string; workspaceId?: string | null }) {
  enforceRateLimit('support', userId, 10, 3600)
  const subject = input.subject.trim()
  const body = input.body.trim()
  if (!subject || subject.length > 120) throw new DomainError('VALIDATION', 'Add a subject (up to 120 characters).', { field: 'subject' })
  if (!body || body.length > 5000) throw new DomainError('VALIDATION', 'Write your message (up to 5000 characters).', { field: 'body' })
  const category = (CATEGORIES as readonly string[]).includes(input.category ?? '') ? input.category! : 'question'
  const id = newId('thr')
  await run(async (tx) => {
    await tx.query(`INSERT INTO threads (id, user_id, workspace_id, subject, category) VALUES ($1,$2,$3,$4,$5)`, [id, userId, input.workspaceId ?? null, subject, category])
    await tx.query(`INSERT INTO messages (id, thread_id, author, body) VALUES ($1,$2,'user',$3)`, [newId('msg'), id, body])
    await tx.query(`INSERT INTO messages (id, thread_id, author, body, created_at) VALUES ($1,$2,'support',$3, now() + interval '1 millisecond')`, [newId('msg'), id, AUTO_REPLY])
  })
  return { id }
}

export async function listThreads(userId: string, status?: 'open' | 'closed'): Promise<ThreadRow[]> {
  const rows = await read((tx) => tx.rows(
    `SELECT t.*, (SELECT count(*)::int FROM messages m WHERE m.thread_id = t.id) AS n, (SELECT body FROM messages m WHERE m.thread_id = t.id ORDER BY created_at DESC LIMIT 1) AS last_body
       FROM threads t WHERE t.user_id = $1 ${status ? 'AND t.status = $2' : ''} ORDER BY t.updated_at DESC LIMIT 100`, status ? [userId, status] : [userId]))
  return rows.map((r) => ({ id: r.id, subject: r.subject, category: r.category, status: r.status, workspaceId: r.workspace_id, createdAt: r.created_at, updatedAt: r.updated_at, messageCount: r.n, lastBody: r.last_body }))
}

export async function getThread(userId: string, id: string): Promise<{ thread: ThreadRow; messages: MessageRow[] }> {
  return read(async (tx) => {
    const t = await tx.one<any>(`SELECT * FROM threads WHERE id = $1 AND user_id = $2`, [id, userId])
    if (!t) throw new DomainError('NOT_FOUND', 'Conversation not found.')
    const ms = await tx.rows(`SELECT * FROM messages WHERE thread_id = $1 ORDER BY created_at`, [id])
    return {
      thread: { id: t.id, subject: t.subject, category: t.category, status: t.status, workspaceId: t.workspace_id, createdAt: t.created_at, updatedAt: t.updated_at, messageCount: ms.length, lastBody: ms[ms.length - 1]?.body ?? null },
      messages: ms.map((m) => ({ id: m.id, author: m.author, body: m.body, createdAt: m.created_at })),
    }
  })
}

export async function replyToThread(userId: string, id: string, body: string) {
  const text = body.trim()
  if (!text || text.length > 5000) throw new DomainError('VALIDATION', 'Write a reply (up to 5000 characters).', { field: 'body' })
  enforceRateLimit('support-reply', userId, 30, 3600)
  await run(async (tx) => {
    const t = await tx.one<any>(`SELECT status FROM threads WHERE id = $1 AND user_id = $2 FOR UPDATE`, [id, userId])
    if (!t) throw new DomainError('NOT_FOUND', 'Conversation not found.')
    if (t.status === 'closed') throw new DomainError('CONFLICT', 'This conversation is closed. Reopen it to reply.')
    await tx.query(`INSERT INTO messages (id, thread_id, author, body) VALUES ($1,$2,'user',$3)`, [newId('msg'), id, text])
    await tx.query(`UPDATE threads SET updated_at = now() WHERE id = $1`, [id])
  })
}

export async function setThreadStatus(userId: string, id: string, status: 'open' | 'closed') {
  const r = await run((tx) => tx.query(`UPDATE threads SET status = $3, updated_at = now() WHERE id = $1 AND user_id = $2 AND status <> $3`, [id, userId, status]))
  if (!r.rowCount) {
    const exists = await read((tx) => tx.one(`SELECT 1 FROM threads WHERE id = $1 AND user_id = $2`, [id, userId]))
    if (!exists) throw new DomainError('NOT_FOUND', 'Conversation not found.')
  }
}
