import { read, tx as run } from '@/lib/db'
import { renewDueSubscriptions } from '@/modules/billing'
import { purgeExpiredEvents } from '@/modules/analytics'
import { checkUpstreamHealth } from '@/modules/config/upstreams'
import { publishSnapshot } from '@/modules/config/snapshot'
import { purgeLapsedAccounts } from '@/modules/workspaces/lifecycle'
import { notifyAdmins } from '@/modules/notifications'
import { quotaMail, send } from '@/modules/mail'

/** Runs `fn` only if no other worker holds the named lock (a transaction-scoped advisory lock, released when this transaction ends). */
async function singleton<T>(name: string, fn: () => Promise<T>): Promise<T | 'skipped'> {
  return run(async (tx) => {
    const got = await tx.one<{ ok: boolean }>(`SELECT pg_try_advisory_xact_lock(hashtext($1)) AS ok`, [`portico:${name}`])
    if (!got?.ok) return 'skipped' as const
    return fn()
  })
}

export async function cleanupExpired(): Promise<number> {
  const a = await run((tx) => tx.query(`DELETE FROM email_tokens WHERE expires_at < now() - interval '1 day'`))
  const b = await run((tx) => tx.query(`DELETE FROM invitations WHERE expires_at < now() - interval '30 days'`))
  const c = await run((tx) => tx.query(`DELETE FROM sessions WHERE expires_at < now() - interval '7 days' OR revoked_at < now() - interval '7 days'`))
  const d = await run((tx) => tx.query(`DELETE FROM idempotency_keys WHERE created_at < now() - interval '24 hours'`))
  return (a.rowCount ?? 0) + (b.rowCount ?? 0) + (c.rowCount ?? 0) + (d.rowCount ?? 0)
}

/** Keys whose rotation overlap just ended drop out of the snapshot (the gateway already rejects them by time). */
export async function pruneExpiredGrace(): Promise<number> {
  const envs = await read((tx) => tx.rows<{ environment_id: string }>(
    `SELECT DISTINCT c.environment_id FROM api_keys k JOIN clients c ON c.id = k.client_id WHERE k.revoked_at IS NULL AND k.grace_until <= now() AND k.grace_until > now() - interval '3 minutes'`))
  for (const e of envs) await run((tx) => publishSnapshot(tx, e.environment_id, { reason: 'rotation overlap ended' }))
  return envs.length
}

/** 80% and 100% of the plan's monthly requests, once each per month, to owners and admins (in-app and dev mail). */
export async function notifyQuotaThresholds(): Promise<number> {
  const rows = await read((tx) => tx.rows<any>(
    `SELECT w.id, w.name, w.slug, (p.limits->>'monthly_requests')::bigint AS cap, count(*)::int AS used
       FROM request_events e JOIN environments v ON v.id = e.environment_id JOIN workspaces w ON w.id = v.workspace_id JOIN plans p ON p.id = w.plan_id
      WHERE e.client_id IS NOT NULL AND e.decision <> 'blocked' AND e.ts >= date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
      GROUP BY w.id, w.name, w.slug, p.limits HAVING count(*) >= 0.8 * (p.limits->>'monthly_requests')::bigint`))
  let n = 0
  const month = new Date().toISOString().slice(0, 7)
  for (const r of rows) {
    const level = r.used >= r.cap ? 100 : 80
    await run(async (tx) => {
      const owners = await tx.rows<{ user_id: string; email: string }>(`SELECT m.user_id, u.email FROM workspace_members m JOIN users u ON u.id = m.user_id WHERE m.workspace_id = $1 AND m.role IN ('owner','admin')`, [r.id])
      const first = await tx.one(`SELECT 1 FROM notifications WHERE workspace_id = $1 AND dedupe_key = $2`, [r.id, `quota:${month}:${level}`])
      if (first) return
      await notifyAdmins(tx, r.id, { kind: 'quota', title: `Monthly requests at ${level}%`, body: `${r.name} used ${r.used.toLocaleString('en-US')} of ${Number(r.cap).toLocaleString('en-US')} requests this month.`, href: `/app/account/billing`, dedupeKey: `quota:${month}:${level}` })
      for (const o of owners) await send(tx, quotaMail(o.email, r.name, level, 'Monthly requests'))
      n++
    })
  }
  return n
}

export async function probeUpstreams(): Promise<number> {
  const rows = await read((tx) => tx.rows<{ id: string; environment_id: string }>(`SELECT id, environment_id FROM upstreams WHERE health_path IS NOT NULL`))
  for (const u of rows) await checkUpstreamHealth(u.environment_id, u.id).catch(() => {})
  return rows.length
}

export const JOBS = {
  'subscriptions.renew': renewDueSubscriptions,
  'events.purge_expired': purgeExpiredEvents,
  'accounts.purge_lapsed': purgeLapsedAccounts,
  'tokens.cleanup': cleanupExpired,
  'keys.prune_grace': pruneExpiredGrace,
  'quota.notify': notifyQuotaThresholds,
  'upstreams.probe': probeUpstreams,
} as const
export type JobName = keyof typeof JOBS

export async function runJob(name: JobName): Promise<number | 'skipped'> {
  return singleton(name, JOBS[name])
}

export async function runAllJobs(): Promise<Record<string, number | 'skipped'>> {
  const out: Record<string, number | 'skipped'> = {}
  for (const name of Object.keys(JOBS) as JobName[]) out[name] = await runJob(name)
  return out
}

