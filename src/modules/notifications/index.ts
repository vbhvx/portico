import { newId } from '@/lib/ids'
import { read, tx as run, type Tx } from '@/lib/db'

export interface NotifyInput { kind: string; title: string; body?: string; href?: string; workspaceId?: string; dedupeKey?: string }

/** In-app notification. A dedupe key makes repeated alerts (e.g. "80% of quota") fire once. */
export async function notify(tx: Tx, userId: string, n: NotifyInput) {
  await tx.query(
    `INSERT INTO notifications (id, user_id, workspace_id, kind, title, body, href, dedupe_key) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING`,
    [newId('ntf'), userId, n.workspaceId ?? null, n.kind, n.title, n.body ?? null, n.href ?? null, n.dedupeKey ?? null])
}

/** Fan out to every owner and admin of a workspace. */
export async function notifyAdmins(tx: Tx, workspaceId: string, n: NotifyInput) {
  const rows = await tx.rows<{ user_id: string }>(`SELECT user_id FROM workspace_members WHERE workspace_id = $1 AND role IN ('owner','admin')`, [workspaceId])
  for (const r of rows) await notify(tx, r.user_id, { ...n, workspaceId })
}

export interface NotificationRow { id: string; kind: string; title: string; body: string | null; href: string | null; read: boolean; createdAt: Date }

export async function listNotifications(userId: string, limit = 50): Promise<{ items: NotificationRow[]; unread: number }> {
  return read(async (tx) => {
    const rows = await tx.rows(`SELECT * FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2`, [userId, limit])
    const unread = (await tx.one<{ n: number }>(`SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL`, [userId]))?.n ?? 0
    return { unread, items: rows.map((r) => ({ id: r.id, kind: r.kind, title: r.title, body: r.body, href: r.href, read: !!r.read_at, createdAt: r.created_at })) }
  })
}

export const unreadCount = async (userId: string) => (await read((tx) => tx.one<{ n: number }>(`SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL`, [userId])))?.n ?? 0

export const markAllRead = (userId: string) => run((tx) => tx.query(`UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL`, [userId]))
