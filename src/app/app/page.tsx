import { redirect } from 'next/navigation'
import { getAuth, homeFor } from '@/lib/server/session'

export const dynamic = 'force-dynamic'

/** /app goes to the last visited workspace, or to onboarding when that is unfinished. */
export default async function AppIndex() {
  const auth = await getAuth()
  if (!auth) redirect('/login?next=%2Fapp')
  if (auth.session.mfaPending) redirect('/verify-otp?next=%2Fapp')
  redirect(await homeFor(auth.user))
}
