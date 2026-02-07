import { env } from '@/lib/env'
import { newId } from '@/lib/ids'
import { read, type Tx } from '@/lib/db'

export interface OutgoingMail { to: string; subject: string; text: string; link?: string }

/**
 * Mail goes to the dev outbox table (readable at /dev/mail). There is no provider integration in this build:
 * a real sender would implement the same `send` and be chosen here. Written inside the caller's transaction so a rolled-back action sends nothing.
 */
export async function send(tx: Tx, mail: OutgoingMail) {
  await tx.query('INSERT INTO dev_mail (id, to_email, subject, body_text, link) VALUES ($1,$2,$3,$4,$5)', [newId('mail'), mail.to, mail.subject, mail.text, mail.link ?? null])
}

export interface DevMailRow { id: string; to: string; subject: string; body: string; link: string | null; createdAt: Date }

export async function listDevMail(limit = 50, to?: string): Promise<DevMailRow[]> {
  const rows = await read((tx) => tx.rows(
    `SELECT id, to_email, subject, body_text, link, created_at FROM dev_mail ${to ? 'WHERE to_email = $2' : ''} ORDER BY created_at DESC LIMIT $1`,
    to ? [Math.min(Math.max(limit, 1), 100), to] : [Math.min(Math.max(limit, 1), 100)]))
  return rows.map((r) => ({ id: r.id, to: r.to_email, subject: r.subject, body: r.body_text, link: r.link, createdAt: r.created_at }))
}

const url = (path: string) => `${env().APP_URL}${path}`

export const verifyEmailMail = (to: string, name: string, token: string): OutgoingMail => {
  const link = url(`/verify-email?token=${encodeURIComponent(token)}`)
  return { to, subject: 'Confirm your email for Portico', link, text: `Hi ${name},\n\nConfirm your email address to create clients and keys:\n${link}\n\nThe link works once and expires in 24 hours. If you did not sign up, ignore this message.` }
}
export const resetPasswordMail = (to: string, token: string): OutgoingMail => {
  const link = url(`/reset-password?token=${encodeURIComponent(token)}`)
  return { to, subject: 'Reset your Portico password', link, text: `Someone asked to reset the password for this address.\n\nChoose a new password:\n${link}\n\nThe link works once and expires in 1 hour. If this was not you, ignore this message.` }
}
export const otpMail = (to: string, code: string, purpose = 'sign in'): OutgoingMail => ({
  to, subject: `Your Portico code: ${code}`, text: `Your one-time code to ${purpose} is ${code}.\n\nIt expires in 10 minutes and works once. If you did not ask for it, change your password.`,
})
export const emailChangeMail = (to: string, token: string): OutgoingMail => {
  const link = url(`/verify-email?token=${encodeURIComponent(token)}`)
  return { to, subject: 'Confirm your new Portico email', link, text: `Confirm this address as your new Portico email:\n${link}\n\nThe link works once and expires in 1 hour.` }
}
export const emailChangedNotice = (to: string, newEmail: string): OutgoingMail => ({
  to, subject: 'Your Portico email was changed', text: `The email on your Portico account was changed to ${newEmail}. If this was not you, contact support right away.`,
})
export const inviteMail = (to: string, workspace: string, inviter: string, role: string, token: string, expires: Date): OutgoingMail => {
  const link = url(`/invite/${encodeURIComponent(token)}`)
  return { to, subject: `${inviter} invited you to ${workspace} on Portico`, link, text: `${inviter} invited you to join ${workspace} as ${role}.\n\nAccept the invitation:\n${link}\n\nSign in or sign up with ${to} to accept. The link works once and expires on ${expires.toUTCString()}.` }
}
export const lockoutMail = (to: string): OutgoingMail => ({
  to, subject: 'Your Portico account was temporarily locked', text: 'There were too many failed sign-in attempts on your account, so sign-in is locked for 15 minutes. If this was not you, reset your password.',
})
export const quotaMail = (to: string, workspace: string, percent: number, what: string): OutgoingMail => ({
  to, subject: `${workspace}: ${what} at ${percent}%`, text: `${what} for ${workspace} reached ${percent}% of its allowance. Upgrade or raise the limit before it blocks traffic.`,
})

