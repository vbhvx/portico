import { Shell } from '@/components/app/shell'
import { VerifyBanner } from '@/components/app/verify-banner'
import { requireAuth } from '@/lib/server/session'
import { unreadCount } from '@/modules/notifications'
import { listWorkspacesForUser } from '@/modules/workspaces'
import { logoutAction, resendVerificationAction } from './actions'

export const dynamic = 'force-dynamic'

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { user } = await requireAuth()
  const [workspaces, unread] = await Promise.all([listWorkspacesForUser(user.id), unreadCount(user.id)])
  return (
    <>
      {!user.emailVerified && <VerifyBanner resend={resendVerificationAction} />}
      <Shell user={{ name: user.displayName, email: user.email, verified: user.emailVerified }} workspaces={workspaces.map((w) => ({ slug: w.slug, name: w.name, role: w.role }))} unread={unread} logout={logoutAction}>
        {children}
      </Shell>
    </>
  )
}
