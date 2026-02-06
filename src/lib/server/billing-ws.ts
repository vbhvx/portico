import 'server-only'
import { getAuth, requireAuth } from './session'
import { listWorkspacesForUser } from '@/modules/workspaces'

/** Billing pages act on one workspace the person owns: the `ws` query parameter, else the last one used. */
export async function billingWorkspace(next: string, wsParam?: string) {
  const { user } = await requireAuth({ next })
  const all = await listWorkspacesForUser(user.id)
  const owned = all.filter((w) => w.role === 'owner')
  const chosen = owned.find((w) => w.slug === wsParam) ?? owned.find((w) => w.id === user.lastWorkspaceId) ?? owned[0] ?? null
  return { user, owned, chosen, others: all.filter((w) => w.role !== 'owner') }
}
export { getAuth }
