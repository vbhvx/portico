import { newId } from '@/lib/ids'
import { read, type Tx } from '@/lib/db'

export interface AuditEntry {
  workspaceId?: string | null
  actorUserId?: string | null
  /** Used when the actor is not a person, e.g. "token:pmt_ab12cd34". */
  actorLabel?: string | null
  action: string
  targetType?: string
  targetId?: string
  diff?: unknown
  ip?: string | null
}

/** Written inside the same transaction as the change it describes, so a change without its audit row cannot commit. */
export async function append(tx: Tx, e: AuditEntry) {
  await tx.query(
    `INSERT INTO audit_logs (id, workspace_id, actor_user_id, actor_label, action, target_type, target_id, diff, ip) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [newId('aud'), e.workspaceId ?? null, e.actorUserId ?? null, e.actorLabel ?? null, e.action, e.targetType ?? null, e.targetId ?? null, e.diff === undefined ? null : JSON.stringify(e.diff), e.ip ?? null],
  )
}

export interface AuditRow {
  id: string; action: string; targetType: string | null; targetId: string | null; diff: any; actor: string | null; createdAt: Date
}

export async function listAudit(workspaceId: string, opts: { action?: string; actor?: string; limit?: number; before?: string } = {}): Promise<AuditRow[]> {
  const params: unknown[] = [workspaceId]
  let where = 'a.workspace_id = $1'
  if (opts.action) { params.push(`${opts.action}%`); where += ` AND a.action LIKE $${params.length}` }
  if (opts.actor) { params.push(opts.actor); where += ` AND a.actor_user_id = $${params.length}` }
  if (opts.before) { params.push(opts.before); where += ` AND a.created_at < $${params.length}::timestamptz` }
  params.push(Math.min(opts.limit ?? 100, 500))
  const rows = await read((tx) => tx.rows(
    `SELECT a.*, COALESCE(u.display_name, a.actor_label) AS actor FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_user_id
      WHERE ${where} ORDER BY a.created_at DESC, a.id DESC LIMIT $${params.length}`, params))
  return rows.map((r) => ({ id: r.id, action: r.action, targetType: r.target_type, targetId: r.target_id, diff: r.diff, actor: r.actor, createdAt: r.created_at }))
}

export async function listAccountActivity(userId: string, limit = 30): Promise<AuditRow[]> {
  const rows = await read((tx) => tx.rows(
    `SELECT * FROM audit_logs WHERE actor_user_id = $1 AND (action LIKE 'auth.%' OR action LIKE 'account.%' OR action LIKE 'mfa.%' OR action LIKE 'session.%' OR action LIKE 'profile.%' OR action LIKE 'oauth.%')
      ORDER BY created_at DESC LIMIT $2`, [userId, limit]))
  return rows.map((r) => ({ id: r.id, action: r.action, targetType: r.target_type, targetId: r.target_id, diff: r.diff, actor: null, createdAt: r.created_at }))
}
