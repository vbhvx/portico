import 'server-only'
import { DomainError } from '@/lib/errors'
import { confirmCredential, requireRecentAuth, type SessionInfo, type User } from '@/modules/identity'
import { raw, str } from './actions'

/**
 * Destructive actions need the password again, and (where the form asks for it) the exact name typed back.
 * `step-up` additionally requires a sign-in or password check in the last 10 minutes.
 */
export async function confirmDestructive(user: User, fd: FormData, opts: { name?: string; stepUp?: SessionInfo } = {}) {
  if (opts.name !== undefined && str(fd, 'confirmName') !== opts.name) throw new DomainError('VALIDATION', 'Type the name exactly to confirm.', { field: 'confirmName' })
  await confirmCredential(user, raw(fd, 'password'), 'destructive')
  if (opts.stepUp) requireRecentAuth(opts.stepUp)
}
