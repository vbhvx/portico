'use server'
import { revalidatePath } from 'next/cache'
import { run, raw, str, strs, type ActionState } from '@/lib/server/actions'
import { actionUser, actionWorkspace } from '@/lib/server/session'
import { confirmDestructive } from '@/lib/server/guards'
import { changePassword, reauthenticate, requestEmailChange, revokeOtherSessions, revokeSession } from '@/modules/identity'
import { beginTotpSetup, confirmTotpSetup, disableTotp, regenerateRecoveryCodes, setEmailOtpEnabled } from '@/modules/identity/mfa'
import { createToken, revokeToken } from '@/modules/tokens'

const refresh = () => revalidatePath('/app/account/security')

export async function changePasswordAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { user, session } = await actionUser()
    if (raw(fd, 'next') !== raw(fd, 'confirm')) return { ok: false, error: 'The two passwords do not match.', field: 'confirm' }
    await changePassword(user.id, raw(fd, 'current'), raw(fd, 'next'), session.id)
    return { ok: true, message: 'Password changed. Other sessions were signed out.' }
  })
}
export async function startTotpAction(): Promise<ActionState> {
  return run(async () => { const { user } = await actionUser(); const s = await beginTotpSetup(user.id); return { ok: true, data: { secret: s.secret, qr: s.qrDataUrl } } })
}
export async function confirmTotpAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => { const { user } = await actionUser(); const codes = await confirmTotpSetup(user.id, str(fd, 'code')); refresh(); return { ok: true, message: 'Authenticator app turned on. Save these recovery codes now.', data: { codes } } })
}
export async function disableTotpAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => { const { user } = await actionUser(); await confirmDestructive(user, fd); await disableTotp(user.id); refresh(); return { ok: true, message: 'Authenticator app turned off.' } })
}
export async function regenCodesAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => { const { user } = await actionUser(); await confirmDestructive(user, fd); const codes = await regenerateRecoveryCodes(user.id); refresh(); return { ok: true, message: 'New codes. The old ones no longer work.', data: { codes } } })
}
export async function emailOtpAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => { const { user } = await actionUser(); await setEmailOtpEnabled(user.id, str(fd, 'enabled') === '1'); refresh(); return { ok: true, message: str(fd, 'enabled') === '1' ? 'Emailed codes are on.' : 'Emailed codes are off.' } })
}
export async function revokeSessionAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => { const { user } = await actionUser(); await revokeSession(user.id, str(fd, 'id')); refresh(); return { ok: true } })
}
export async function revokeOthersAction(_p?: ActionState, _fd?: FormData): Promise<ActionState> {
  return run(async () => { const { user, session } = await actionUser(); await revokeOtherSessions(user.id, session.id); refresh(); return { ok: true, message: 'Signed out everywhere else.' } })
}
export async function reauthAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => { const { user, session } = await actionUser(); await reauthenticate(user, session.id, raw(fd, 'password')); refresh(); return { ok: true, message: 'Confirmed for the next 10 minutes.' } })
}
export async function changeEmailAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => { const { user, session } = await actionUser(); await requestEmailChange(user, session, str(fd, 'email'), raw(fd, 'password')); return { ok: true, message: 'Confirmation sent to the new address (development outbox). The change applies when you open it.' } })
}
export async function createTokenAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await actionWorkspace(str(fd, 'ws'))
    const t = await createToken(ctx, { name: str(fd, 'name'), scopes: strs(fd, 'scopes'), expiresInDays: Number(str(fd, 'days')) || null })
    refresh()
    return { ok: true, message: 'Token created.', data: { key: t.plaintext, note: 'Send it as: Authorization: Bearer <token> to /api/v1.' } }
  })
}
export async function revokeTokenAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => { const { ctx, user } = await actionWorkspace(str(fd, 'ws')); await confirmDestructive(user, fd); await revokeToken(ctx, str(fd, 'id')); refresh(); return { ok: true } })
}
