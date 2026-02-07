import { read, tx as run } from '@/lib/db'
import type { User } from '@/modules/identity'

export interface ChecklistItem { key: string; title: string; done: boolean; href: string; hint: string }

/** Mark a client-side milestone (tester used, log opened). Stored on the user so it survives workspaces. */
export async function markChecklist(userId: string, key: 'tested' | 'logSeen') {
  await run((tx) => tx.query(`UPDATE users SET preferences = jsonb_set(preferences, '{checklist}', coalesce(preferences->'checklist', '{}'::jsonb) || jsonb_build_object($2::text, true)) WHERE id = $1`, [userId, key]))
}

/** The launch checklist for one workspace. Everything except the two milestones is derived from real data. */
export async function launchChecklist(user: Pick<User, 'id' | 'emailVerified' | 'preferences'>, ws: { id: string; slug: string }, envName = 'production'): Promise<ChecklistItem[]> {
  const base = `/app/w/${ws.slug}/e/${envName}`
  const c = await read((tx) => tx.one<{ upstreams: number; routes: number; keys: number }>(
    `SELECT (SELECT count(*)::int FROM upstreams u JOIN environments e ON e.id = u.environment_id WHERE e.workspace_id = $1) AS upstreams,
            (SELECT count(*)::int FROM routes r JOIN environments e ON e.id = r.environment_id WHERE e.workspace_id = $1) AS routes,
            (SELECT count(*)::int FROM api_keys k JOIN clients c ON c.id = k.client_id JOIN environments e ON e.id = c.environment_id WHERE e.workspace_id = $1) AS keys`, [ws.id]))
  const cl = (user.preferences as any).checklist ?? {}
  return [
    { key: 'verify', title: 'Verify your email', done: user.emailVerified, href: '/verify-email', hint: 'Needed before you can create clients and keys.' },
    { key: 'upstream', title: 'Register an upstream', done: (c?.upstreams ?? 0) > 0, href: `${base}/upstreams`, hint: 'The backend service Portico forwards to.' },
    { key: 'route', title: 'Create a route', done: (c?.routes ?? 0) > 0, href: `${base}/routes`, hint: 'Map a public path to that upstream.' },
    { key: 'client', title: 'Create a client and its first key', done: (c?.keys ?? 0) > 0, href: `${base}/clients`, hint: 'The key is shown once. Copy it.' },
    { key: 'tested', title: 'Send a test request', done: !!cl.tested, href: `${base}/test`, hint: 'Use the in-console tester with your new key.' },
    { key: 'logSeen', title: 'See it in the live request log', done: !!cl.logSeen, href: `${base}/logs`, hint: 'Open the record and read its decision.' },
  ]
}
