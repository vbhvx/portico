import * as OTPAuth from 'otpauth'
import { describe, expect, it } from 'vitest'
import { read } from '@/lib/db'

import { DomainError } from '@/lib/errors'
import { kv } from '@/lib/kv'
import { changePassword, getSessionUser, listSessions, login, requestEmailChange, requestPasswordReset, resetPassword, resendVerification, revokeOtherSessions, revokeSession, signup, verifyEmail, requireRecentAuth, reauthenticate, REAUTH_WINDOW_MS } from '@/modules/identity'
import { beginTotpSetup, completeMfa, confirmTotpSetup, mfaStatus, regenerateRecoveryCodes, sendEmailOtp, setEmailOtpEnabled } from '@/modules/identity/mfa'
import { deactivateAccount, requestAccountDeletion, deletionPlan, deleteWorkspace, purgeLapsedAccounts } from '@/modules/workspaces/lifecycle'
import { acceptInvitation, changeMemberRole, inviteMember, listMembers, removeMember, resolveEnv, resolveWorkspace, transferOwnership, previewInvitation } from '@/modules/workspaces'
import { createClient, issueKey } from '@/modules/config/clients'
import { createRoute, getRoute, listRoutes } from '@/modules/config/routes'
import { createUpstream, getUpstream } from '@/modules/config/upstreams'
import { getSubscription, changePlan, cancelSubscription, resumeSubscription, addCard, renewDueSubscriptions, listInvoices, listCards, removeCard } from '@/modules/billing'
import { createThread, getThread, listThreads, replyToThread, setThreadStatus } from '@/modules/inbox'
import { createToken, authenticateToken, revokeToken } from '@/modules/tokens'
import { listNotifications, markAllRead } from '@/modules/notifications'
import { listAudit } from '@/modules/audit'
import { runJob } from '@/modules/jobs'
import { tx } from '@/lib/db'
import { lastMailLink, lastOtp, makeUser, makeWorkspace, memberCtx, startUpstream, testGateway, tokenFromLink, uniq } from '../helpers'

const fails = async (p: Promise<unknown>, code: string) => { try { await p } catch (e) { expect((e as DomainError).code, (e as Error).message).toBe(code); return } throw new Error(`expected ${code}`) }
const totp = (secret: string) => new OTPAuth.TOTP({ algorithm: 'SHA1', digits: 6, period: 30, secret: OTPAuth.Secret.fromBase32(secret) })

describe('accounts and sessions', () => {
  it('signs up unverified, verifies by emailed link once, and refuses a duplicate address', async () => {
    const u = await makeUser({ verified: false })
    expect(u.user.emailVerified).toBe(false)
    const link = await lastMailLink(u.email, 'Confirm')
    expect(await verifyEmail(tokenFromLink(link))).toMatchObject({ kind: 'verified' })
    await fails(verifyEmail(tokenFromLink(link)), 'TOKEN_USED')
    await fails(verifyEmail('nonsense'), 'TOKEN_INVALID')
    await fails(signup({ email: u.email.toUpperCase(), password: 'another password', displayName: 'X' }, {}), 'CONFLICT')
    await fails(signup({ email: uniq() + '@example.test', password: 'short', displayName: 'X' }, {}), 'VALIDATION')
    kv.reset()
    const v2 = await makeUser({ verified: false })
    await resendVerification(v2.id)
    expect((await getSessionUser(v2.sessionToken))?.user.emailVerified).toBe(false)
  })

  it('logs in, rejects bad passwords with one generic message and locks out after repeated failures', async () => {
    const u = await makeUser()
    expect((await login({ email: u.email, password: u.password }, {})).outcome).toBe('ok')
    kv.reset()
    const bad = await login({ email: u.email, password: 'wrong password' }, {}).catch((e) => e)
    const unknown = await login({ email: 'nobody@example.test', password: 'wrong password' }, {}).catch((e) => e)
    expect(bad.message).toBe(unknown.message)
    for (let i = 0; i < 4; i++) await login({ email: u.email, password: 'wrong password' }, {}).catch(() => {})
    kv.reset()
    await fails(login({ email: u.email, password: u.password }, {}), 'ACCOUNT_LOCKED')
  })

  it('requires a second factor after the password when 2FA is on: TOTP, emailed code and recovery code', async () => {
    const u = await makeUser()
    const setup = await beginTotpSetup(u.id)
    await fails(confirmTotpSetup(u.id, '000000'), 'VALIDATION')
    const codes = await confirmTotpSetup(u.id, totp(setup.secret).generate())
    expect(codes).toHaveLength(10)
    expect(await mfaStatus(u.id)).toMatchObject({ totp: true, recoveryRemaining: 10 })
    await setEmailOtpEnabled(u.id, true)

    const l = await login({ email: u.email, password: u.password }, {})
    expect(l.outcome).toBe('mfa_required')
    let s = (await getSessionUser(l.sessionToken))!
    expect(s.session.mfaPending).toBe(true)
    await fails(completeMfa(u.id, s.session.id, 'totp', '123456'), 'UNAUTHENTICATED')
    // the same TOTP step cannot be replayed after it was used during setup
    await fails(completeMfa(u.id, s.session.id, 'totp', totp(setup.secret).generate()), 'UNAUTHENTICATED')
    await sendEmailOtp(u.id)
    await completeMfa(u.id, s.session.id, 'email', await lastOtp(u.email))
    expect((await getSessionUser(l.sessionToken))!.session.mfaPending).toBe(false)

    kv.reset()
    const l2 = await login({ email: u.email, password: u.password }, {})
    s = (await getSessionUser(l2.sessionToken))!
    await completeMfa(u.id, s.session.id, 'recovery', codes[0]!)
    kv.reset()
    const l3 = await login({ email: u.email, password: u.password }, {})
    s = (await getSessionUser(l3.sessionToken))!
    await fails(completeMfa(u.id, s.session.id, 'recovery', codes[0]!), 'UNAUTHENTICATED') // single use
    expect((await regenerateRecoveryCodes(u.id))).toHaveLength(10)
  })

  it('emailed codes are single use and die after five wrong tries', async () => {
    const u = await makeUser()
    await setEmailOtpEnabled(u.id, true)
    const l = await login({ email: u.email, password: u.password }, {})
    const s = (await getSessionUser(l.sessionToken))!
    await sendEmailOtp(u.id)
    const code = await lastOtp(u.email)
    for (let i = 0; i < 4; i++) await completeMfa(u.id, s.session.id, 'email', '999999').catch(() => {})
    kv.reset()
    await completeMfa(u.id, s.session.id, 'email', '999999').catch(() => {})
    kv.reset()
    await fails(completeMfa(u.id, s.session.id, 'email', code), 'UNAUTHENTICATED')
  })

  it('resets a password with a single-use link, signs out everywhere, and the old password stops working', async () => {
    const u = await makeUser()
    await requestPasswordReset(u.email, {})
    const token = tokenFromLink(await lastMailLink(u.email, 'Reset'))
    await resetPassword(token, 'brand new password', {})
    expect(await getSessionUser(u.sessionToken)).toBeNull()
    await fails(resetPassword(token, 'another one here', {}), 'TOKEN_USED')
    await fails(login({ email: u.email, password: u.password }, {}), 'UNAUTHENTICATED')
    expect((await login({ email: u.email, password: 'brand new password' }, {})).outcome).toBe('ok')
    kv.reset()
    await requestPasswordReset('ghost@example.test', {}) // never reveals whether the address exists
  })

  it('lists and revokes sessions; changing the password keeps only the current one', async () => {
    const u = await makeUser()
    const a = await login({ email: u.email, password: u.password }, {})
    const b = await login({ email: u.email, password: u.password }, {})
    const cur = (await getSessionUser(b.sessionToken))!
    const list = await listSessions(u.id, cur.session.id)
    expect(list.length).toBeGreaterThanOrEqual(3)
    expect(list.find((s) => s.current)).toBeTruthy()
    await revokeSession(u.id, (await getSessionUser(a.sessionToken))!.session.id)
    expect(await getSessionUser(a.sessionToken)).toBeNull()
    await fails(changePassword(u.id, 'wrong', 'new password here', cur.session.id), 'UNAUTHENTICATED')
    await changePassword(u.id, u.password, 'new password here', cur.session.id)
    expect(await getSessionUser(u.sessionToken)).toBeNull()
    expect(await getSessionUser(b.sessionToken)).not.toBeNull()
    await revokeOtherSessions(u.id, cur.session.id)
  })

  it('asks for the password again when the last sign-in is older than 10 minutes (step-up)', async () => {
    const u = await makeUser()
    const s = (await getSessionUser(u.sessionToken))!
    expect(() => requireRecentAuth(s.session)).not.toThrow()
    const old = { ...s.session, createdAt: new Date(Date.now() - REAUTH_WINDOW_MS - 1000), reauthAt: null }
    expect(() => requireRecentAuth(old)).toThrow(DomainError)
    await tx((t) => t.query(`UPDATE sessions SET created_at = now() - interval '1 hour', reauth_at = NULL WHERE id = $1`, [s.session.id]))
    const stale = (await getSessionUser(u.sessionToken))!
    await fails(requestEmailChange(stale.user, stale.session, `${uniq()}@example.test`, u.password), 'REAUTH_REQUIRED')
    await fails(reauthenticate(stale.user, stale.session.id, 'nope'), 'UNAUTHENTICATED')
    await reauthenticate(stale.user, stale.session.id, u.password)
    const fresh = (await getSessionUser(u.sessionToken))!
    const next = `${uniq()}@example.test`
    await requestEmailChange(fresh.user, fresh.session, next, u.password)
    expect(await verifyEmail(tokenFromLink(await lastMailLink(next, 'new Portico')))).toMatchObject({ kind: 'changed' })
    expect((await login({ email: next, password: u.password }, {})).outcome).toBe('ok')
  })
})

describe('account lifecycle', () => {
  it('deactivation signs out everywhere and stops keys; logging in offers reactivation and restores them', async () => {
    const up = await startUpstream()
    const u = await makeUser()
    const w = await makeWorkspace({ id: u.id, displayName: 'U' })
    const upId = (await createUpstream(w.prod, { name: 'a', base_url: up.url })).id
    await createRoute(w.prod, { name: 'r', path_pattern: '/r', methods: ['GET'], upstream_id: upId })
    const c = await createClient(w.prod, { name: 'c' })
    const k = await issueKey(w.prod, c.id)
    const gw = testGateway()
    await gw.sync()
    const hit = () => gw.call(w.slug, 'production', '/r', { headers: { authorization: `Bearer ${k.plaintext}` } })
    expect((await hit()).res.status).toBe(200)

    await fails(deactivateAccount(u.user, 'wrong password'), 'UNAUTHENTICATED')
    await deactivateAccount(u.user, u.password)
    expect(await getSessionUser(u.sessionToken)).toBeNull()
    await gw.sync()
    expect((await hit()).res.status).toBe(404) // nothing is served for a deactivated owner
    await fails(login({ email: u.email, password: u.password }, {}), 'ACCOUNT_DEACTIVATED')
    expect((await login({ email: u.email, password: u.password, reactivate: true }, {})).outcome).toBe('ok')
    await gw.sync()
    expect((await hit()).res.status).toBe(200)
    await gw.emitter.stop(); await gw.pool.close(); await up.close()
  })

  it('purges accounts deactivated for more than 30 days', async () => {
    const u = await makeUser()
    const w = await makeWorkspace({ id: u.id, displayName: 'U' })
    await deactivateAccount(u.user, u.password)
    await tx((t) => t.query(`UPDATE users SET deactivated_at = now() - interval '31 days' WHERE id = $1`, [u.id]))
    expect(await purgeLapsedAccounts()).toBeGreaterThanOrEqual(1)
    expect(await read((t) => t.one(`SELECT 1 FROM users WHERE id = $1`, [u.id]))).toBeUndefined()
    expect(await read((t) => t.one(`SELECT 1 FROM workspaces WHERE slug = $1`, [w.slug]))).toBeUndefined()
  })

  it('deletion needs the password and an emailed code, purges owned workspaces, and tombstones the gateway config', async () => {
    const up = await startUpstream()
    const u = await makeUser()
    const w = await makeWorkspace({ id: u.id, displayName: 'U' })
    await createUpstream(w.prod, { name: 'a', base_url: up.url })
    const c = await createClient(w.prod, { name: 'c' })
    await issueKey(w.prod, c.id)
    const gw = testGateway()
    await gw.sync()
    expect(gw.state.resolve(w.slug, 'production')).toBeTruthy()

    await sendEmailOtp(u.id, 'delete your account')
    const code = await lastOtp(u.email)
    await fails(requestAccountDeletion(u.user, { password: 'wrong', code }), 'UNAUTHENTICATED')
    await fails(requestAccountDeletion(u.user, { password: u.password, code: '000000' }), 'UNAUTHENTICATED')
    expect((await deletionPlan(u.id)).willDelete.map((x) => x.name)).toHaveLength(1)
    await requestAccountDeletion(u.user, { password: u.password, code })

    expect(await read((t) => t.one(`SELECT 1 FROM users WHERE id = $1`, [u.id]))).toBeUndefined()
    expect(await read((t) => t.one(`SELECT 1 FROM clients WHERE id = $1`, [c.id]))).toBeUndefined()
    await gw.sync()
    expect(gw.state.resolve(w.slug, 'production')).toBeTruthy() // address still known, but empty:
    expect((await gw.call(w.slug, 'production', '/r')).res.status).toBe(404)
    await gw.emitter.stop(); await gw.pool.close(); await up.close()
  })

  it('blocks deletion while the account owns a workspace that other people use', async () => {
    const owner = await makeUser()
    const w = await makeWorkspace({ id: owner.id, displayName: 'O' })
    const other = await makeUser()
    await inviteMember(w.ws, other.email, 'admin')
    await acceptInvitation({ id: other.id, email: other.email, displayName: 'Other' }, tokenFromLink(await lastMailLink(other.email, 'invited')))
    await sendEmailOtp(owner.id)
    await fails(requestAccountDeletion(owner.user, { password: owner.password, code: await lastOtp(owner.email) }), 'LAST_OWNER')
    const ws = await resolveWorkspace({ id: owner.id, displayName: 'O' }, w.slug)
    await transferOwnership(ws, other.id)
    await sendEmailOtp(owner.id)
    await requestAccountDeletion(owner.user, { password: owner.password, code: await lastOtp(owner.email) })
    expect((await listMembers(w.ws.workspace.id)).map((m) => [m.userId, m.role])).toEqual([[other.id, 'owner']])
  })

  it('deleting a workspace needs the owner, the typed name and a fresh sign-in', async () => {
    const u = await makeUser()
    const w = await makeWorkspace({ id: u.id, displayName: 'U' })
    const s = (await getSessionUser(u.sessionToken))!
    await fails(deleteWorkspace(w.ws, s.user, s.session, { password: u.password, confirmName: 'wrong' }), 'VALIDATION')
    await fails(deleteWorkspace(w.ws, s.user, s.session, { password: 'bad', confirmName: w.ws.workspace.name }), 'UNAUTHENTICATED')
    await deleteWorkspace(w.ws, s.user, s.session, { password: u.password, confirmName: w.ws.workspace.name })
    await fails(resolveWorkspace({ id: u.id, displayName: 'U' }, w.slug), 'NOT_FOUND')
  })
})

describe('workspaces, roles and isolation', () => {
  it('invitations: pending, mismatched address refused, accepted once, role applied', async () => {
    const owner = await makeUser()
    const w = await makeWorkspace({ id: owner.id, displayName: 'O' })
    const dev = await makeUser()
    await inviteMember(w.ws, dev.email, 'developer')
    await fails(inviteMember(w.ws, dev.email, 'viewer'), 'CONFLICT')
    const token = tokenFromLink(await lastMailLink(dev.email, 'invited'))
    expect(await previewInvitation(token)).toMatchObject({ state: 'pending', role: 'developer' })
    const stranger = await makeUser()
    await fails(acceptInvitation({ id: stranger.id, email: stranger.email, displayName: 'S' }, token), 'FORBIDDEN')
    await acceptInvitation({ id: dev.id, email: dev.email, displayName: 'D' }, token)
    await fails(acceptInvitation({ id: dev.id, email: dev.email, displayName: 'D' }, token), 'TOKEN_INVALID')
    expect((await listMembers(w.ws.workspace.id)).find((m) => m.userId === dev.id)?.role).toBe('developer')
    await fails(inviteMember(w.ws, 'x@example.test', 'owner' as any), 'FORBIDDEN')
  })

  it('role matrix: developers write staging only, viewers read only, admins cannot touch billing or delete', async () => {
    const owner = await makeUser()
    const w = await makeWorkspace({ id: owner.id, displayName: 'O' })
    const up = await startUpstream()
    const upProd = (await createUpstream(w.prod, { name: 'u', base_url: up.url })).id
    const mk = async (role: 'admin' | 'developer' | 'viewer') => {
      const m = await makeUser()
      await inviteMember(w.ws, m.email, role)
      await acceptInvitation({ id: m.id, email: m.email, displayName: role }, tokenFromLink(await lastMailLink(m.email, 'invited')))
      return m
    }
    const dev = await mk('developer')
    const viewer = await mk('viewer')
    const admin = await mk('admin')
    const devStaging = await memberCtx(dev.id, 'dev', w.slug, 'staging')
    const devProd = await memberCtx(dev.id, 'dev', w.slug, 'production')
    const viewerProd = await memberCtx(viewer.id, 'v', w.slug, 'production')
    const adminProd = await memberCtx(admin.id, 'a', w.slug, 'production')

    const stagingUp = (await createUpstream(devStaging, { name: 's', base_url: up.url })).id
    await createRoute(devStaging, { name: 'sr', path_pattern: '/s', methods: ['GET'], upstream_id: stagingUp })
    await fails(createRoute(devProd, { name: 'pr', path_pattern: '/p', methods: ['GET'], upstream_id: upProd }), 'FORBIDDEN')
    await fails(createRoute(viewerProd, { name: 'pr', path_pattern: '/p', methods: ['GET'], upstream_id: upProd }), 'FORBIDDEN')
    await fails(createClient(viewerProd, { name: 'x' }), 'FORBIDDEN')
    const { setRatePolicy } = await import('@/modules/config/policies')
    await fails(setRatePolicy(devStaging, { scope: 'default', limit: 5, window_seconds: 1 }), 'FORBIDDEN')
    await setRatePolicy(adminProd, { scope: 'default', limit: 5, window_seconds: 1 })
    await fails(inviteMember(await resolveWorkspace({ id: dev.id, displayName: 'd' }, w.slug), 'q@example.test', 'viewer'), 'FORBIDDEN')
    await fails(changeMemberRole(await resolveWorkspace({ id: admin.id, displayName: 'a' }, w.slug), viewer.id, 'admin'), 'FORBIDDEN')
    await fails(removeMember(await resolveWorkspace({ id: admin.id, displayName: 'a' }, w.slug), owner.id), 'LAST_OWNER')
    const { can } = await import('@/modules/workspaces/rbac')
    expect(can('admin', 'billing.manage')).toBe(false)
    expect(can('admin', 'workspace.delete')).toBe(false)
    expect(can('viewer', 'audit.read')).toBe(true)
    expect(can('developer', 'audit.read')).toBe(false)
    await removeMember(await resolveWorkspace({ id: viewer.id, displayName: 'v' }, w.slug), viewer.id) // leaving is always allowed
    await up.close()
  })

  it('tenant isolation: workspace B cannot see or touch workspace A by id, and gets the same 404 as a missing one', async () => {
    const a = await makeUser(); const b = await makeUser()
    const wa = await makeWorkspace({ id: a.id, displayName: 'A' })
    const wb = await makeWorkspace({ id: b.id, displayName: 'B' })
    const up = await startUpstream()
    const upA = (await createUpstream(wa.prod, { name: 'u', base_url: up.url })).id
    const rA = (await createRoute(wa.prod, { name: 'r', path_pattern: '/r', methods: ['GET'], upstream_id: upA })).id
    const cA = (await createClient(wa.prod, { name: 'c' })).id
    const kA = await issueKey(wa.prod, cA)

    await fails(resolveWorkspace({ id: b.id, displayName: 'B' }, wa.slug), 'NOT_FOUND')
    await fails(resolveWorkspace({ id: b.id, displayName: 'B' }, 'does-not-exist'), 'NOT_FOUND')
    const { updateRoute, deleteRoute } = await import('@/modules/config/routes')
    const { revokeKey, setClientStatus, listKeys, getClient } = await import('@/modules/config/clients')
    const { deleteUpstream } = await import('@/modules/config/upstreams')
    await fails(getRoute(wb.prod.env.id, rA), 'NOT_FOUND')
    await fails(updateRoute(wb.prod, rA, { name: 'r', path_pattern: '/r', methods: ['GET'], upstream_id: upA }), 'NOT_FOUND')
    await fails(deleteRoute(wb.prod, rA), 'NOT_FOUND')
    await fails(getUpstream(wb.prod.env.id, upA), 'NOT_FOUND')
    await fails(deleteUpstream(wb.prod, upA), 'NOT_FOUND')
    await fails(revokeKey(wb.prod, kA.id), 'NOT_FOUND')
    await fails(setClientStatus(wb.prod, cA, 'suspended'), 'NOT_FOUND')
    await fails(getClient(wb.prod.env.id, cA), 'NOT_FOUND')
    expect(await listKeys(wb.prod.env.id, cA)).toEqual([])
    expect(await listRoutes(wb.prod.env.id)).toEqual([])
    await fails(createRoute(wb.prod, { name: 'x', path_pattern: '/x', methods: ['GET'], upstream_id: upA }), 'VALIDATION') // upstream from another environment
    // a key of workspace A never authenticates against workspace B's environment
    const gw = testGateway(); await gw.sync()
    await createRoute(wb.prod, { name: 'x', path_pattern: '/r', methods: ['GET'], upstream_id: (await createUpstream(wb.prod, { name: 'bu', base_url: up.url })).id })
    await gw.sync()
    expect((await gw.call(wb.slug, 'production', '/r', { headers: { authorization: `Bearer ${kA.plaintext}` } })).res.status).toBe(401)
    // staging and production of one workspace are separate too
    expect((await gw.call(wa.slug, 'staging', '/r', { headers: { authorization: `Bearer ${kA.plaintext}` } })).res.status).toBe(404)
    await gw.emitter.stop(); await gw.pool.close(); await up.close()
  })

  it('audit log is scoped to the workspace and records who did what', async () => {
    const u = await makeUser()
    const w = await makeWorkspace({ id: u.id, displayName: 'Ursula' })
    await createClient(w.prod, { name: 'audited' })
    const rows = await listAudit(w.ws.workspace.id)
    expect(rows.map((r) => r.action)).toEqual(expect.arrayContaining(['workspace.created', 'client.created']))
    expect(rows.find((r) => r.action === 'client.created')?.actor).toBe('Test User')
    expect(await listAudit('wsp_other')).toEqual([])
  })
})

describe('management tokens', () => {
  it('authenticate by scope, are workspace-bound, and stop when revoked', async () => {
    const u = await makeUser()
    const w = await makeWorkspace({ id: u.id, displayName: 'U' })
    const t = await createToken(w.ws, { name: 'ci', scopes: ['config:read', 'routes:write'] })
    expect(t.plaintext).toMatch(/^pmt_[0-9A-Za-z]{8}_[0-9A-Za-z]{32}$/)
    const ctx = await authenticateToken(t.plaintext)
    expect(ctx.workspace.slug).toBe(w.slug)
    const env = await resolveEnv(ctx, 'production')
    const up = await startUpstream()
    const { assertCan } = await import('@/modules/workspaces/rbac')
    expect(() => assertCan(env, 'routes.write')).not.toThrow()
    expect(() => assertCan(env, 'clients.write')).toThrow(DomainError)
    expect(() => assertCan(env, 'members.manage')).toThrow(DomainError)
    await createUpstream(env, { name: 'via-token', base_url: up.url })
    expect((await listAudit(ctx.workspace.id)).find((a) => a.action === 'upstream.created')?.actor).toMatch(/^token:[0-9A-Za-z]{8}$/)
    await fails(authenticateToken('pmt_AAAAAAAA_' + 'x'.repeat(32)), 'UNAUTHENTICATED')
    const listed = (await import('@/modules/tokens')).listTokens
    await revokeToken(w.ws, (await listed(ctx.workspace.id))[0]!.id)
    await fails(authenticateToken(t.plaintext), 'UNAUTHENTICATED')
    await up.close()
  })
})

describe('billing (simulated)', () => {
  it('upgrades now, schedules downgrades for the period end, cancels and resumes, and renews on schedule', async () => {
    const u = await makeUser()
    const w = await makeWorkspace({ id: u.id, displayName: 'U' })
    const id = w.ws.workspace.id
    expect((await getSubscription(id)).plan.id).toBe('free')
    await fails(changePlan(id, 'team', { userId: u.id }), 'VALIDATION') // needs a card
    await fails(addCard(id, { number: '1234 5678 9012 3456', expMonth: 12, expYear: 2099 }, { userId: u.id }), 'VALIDATION')
    await fails(addCard(id, { number: '4242424242424242', expMonth: 1, expYear: 2020 }, { userId: u.id }), 'VALIDATION')
    await addCard(id, { number: '4242 4242 4242 4242', expMonth: 12, expYear: new Date().getUTCFullYear() + 2 }, { userId: u.id })
    expect(JSON.stringify(await listCards(id))).not.toContain('4242424242424242')
    expect(await changePlan(id, 'scale', { userId: u.id })).toEqual({ effective: 'now' })
    expect((await getSubscription(id)).plan.id).toBe('scale')
    const inv = await listInvoices(id)
    expect(inv[0]).toMatchObject({ planId: 'scale', amountCents: 19900 })
    expect(inv[0]!.number).toMatch(/^SIM-/)
    expect(await changePlan(id, 'team', { userId: u.id })).toEqual({ effective: 'period_end' })
    expect((await getSubscription(id)).pendingPlan?.id).toBe('team')
    await resumeSubscription(id, { userId: u.id })
    await cancelSubscription(id, { userId: u.id })
    expect((await getSubscription(id)).status).toBe('canceling')
    await tx((t) => t.query(`UPDATE subscriptions SET current_period_end = now() - interval '1 minute' WHERE workspace_id = $1`, [id]))
    await renewDueSubscriptions()
    const after = await getSubscription(id)
    expect(after.plan.id).toBe('free')
    expect(after.status).toBe('active')
    const cards = await listCards(id)
    await removeCard(id, cards[0]!.id, { userId: u.id })
  })

  it('refuses a downgrade that does not fit current usage, and plan changes alter what the gateway enforces', async () => {
    const u = await makeUser()
    const w = await makeWorkspace({ id: u.id, displayName: 'U' }, 'team')
    const up = await startUpstream()
    const upId = (await createUpstream(w.prod, { name: 'u', base_url: up.url })).id
    for (let i = 0; i < 4; i++) await createRoute(w.prod, { name: `r${i}`, path_pattern: `/r${i}`, methods: ['GET'], upstream_id: upId })
    await fails(changePlan(w.ws.workspace.id, 'free', { userId: u.id }), 'VALIDATION')
    const snap = (await read((t) => t.one<any>(`SELECT snapshot FROM config_versions WHERE environment_id = $1 ORDER BY version DESC LIMIT 1`, [w.prod.env.id])))!.snapshot
    expect(snap.environment.planMonthlyRequests).toBe(5_000_000)
    await up.close()
  })
})

describe('support inbox and notifications', () => {
  it('opens threads, replies, closes and reopens; threads are private to their owner', async () => {
    const u = await makeUser(); const other = await makeUser()
    const { id } = await createThread(u.id, { subject: 'Key rotation question', body: 'How long is the overlap?', category: 'question' })
    const t = await getThread(u.id, id)
    expect(t.messages.map((m) => m.author)).toEqual(['user', 'support'])
    await replyToThread(u.id, id, 'Thanks')
    await setThreadStatus(u.id, id, 'closed')
    await fails(replyToThread(u.id, id, 'more'), 'CONFLICT')
    await setThreadStatus(u.id, id, 'open')
    await replyToThread(u.id, id, 'more')
    expect((await listThreads(u.id, 'open')).map((x) => x.id)).toContain(id)
    await fails(getThread(other.id, id), 'NOT_FOUND')
    await fails(createThread(u.id, { subject: '', body: 'x' }), 'VALIDATION')
  })

  it('revoking a key notifies owners; mark-all-read clears the unread count', async () => {
    const u = await makeUser()
    const w = await makeWorkspace({ id: u.id, displayName: 'U' })
    const c = await createClient(w.prod, { name: 'c' })
    const k = await issueKey(w.prod, c.id)
    const { revokeKey } = await import('@/modules/config/clients')
    await revokeKey(w.prod, k.id)
    const before = await listNotifications(u.id)
    expect(before.unread).toBeGreaterThan(0)
    await markAllRead(u.id)
    expect((await listNotifications(u.id)).unread).toBe(0)
  })
})

describe('jobs', () => {
  it('runs each scheduled job without error and applies retention by plan', async () => {
    const u = await makeUser()
    const w = await makeWorkspace({ id: u.id, displayName: 'U' })
    const old = new Date(Date.now() - 10 * 86_400_000).toISOString()
    const recent = new Date().toISOString()
    const { ingestEvents, queryLogs } = await import('@/modules/analytics')
    const ev = (id: string, ts: string) => ({ id, ts, request_id: id, environment_id: w.prod.env.id, route_id: null, client_id: null, key_id: null, method: 'GET', path_template: '/x', status: 200, decision: 'allowed' as const, reason: null, detail: null, latency_ms: 5, upstream_ms: 4, bytes_in: 0, bytes_out: 10, ip_hash: null })
    const oldId = `evt_old_${uniq()}`, newId = `evt_new_${uniq()}`
    expect(await ingestEvents([ev(oldId, old), ev(newId, recent), ev(newId, recent), { bogus: true } as any])).toEqual({ accepted: 2, rejected: 1 })
    expect(await ingestEvents([{ ...ev(`evt_x_${uniq()}`, recent), environment_id: 'env_unknown' }])).toEqual({ accepted: 0, rejected: 1 })
    await runJob('events.purge_expired') // Free keeps 7 days
    const left = await queryLogs(w.prod.env.id, { from: new Date(Date.now() - 6 * 86_400_000), limit: 100 })
    expect(left.data.map((r) => r.id)).toEqual([newId])
    for (const j of ['subscriptions.renew', 'tokens.cleanup', 'keys.prune_grace', 'quota.notify', 'upstreams.probe', 'accounts.purge_lapsed'] as const) expect(typeof (await runJob(j))).toBe('number')
    await expect(queryLogs(w.prod.env.id, { from: new Date(Date.now() - 8 * 86_400_000) })).rejects.toMatchObject({ code: 'RANGE_TOO_WIDE' })
  })

  it('notifies at 80 and 100 percent of the monthly plan quota, once', async () => {
    const u = await makeUser()
    const w = await makeWorkspace({ id: u.id, displayName: 'U' })
    await tx((t) => t.query(`UPDATE plans SET limits = jsonb_set(limits, '{monthly_requests}', '10') WHERE id = 'free'`))
    try {
      const { ingestEvents } = await import('@/modules/analytics')
      const rows = Array.from({ length: 9 }, (_, i) => ({ id: `evt_q${uniq()}${i}`, ts: new Date().toISOString(), request_id: 'r', environment_id: w.prod.env.id, route_id: null, client_id: 'cl_x', key_id: null, method: 'GET', path_template: '/x', status: 200, decision: 'allowed' as const, reason: null, detail: null, latency_ms: 1, upstream_ms: 1, bytes_in: 0, bytes_out: 0, ip_hash: null }))
      await ingestEvents(rows)
      await runJob('quota.notify'); await runJob('quota.notify')
      const n = (await listNotifications(u.id)).items.filter((x) => x.kind === 'quota')
      expect(n.map((x) => x.title)).toEqual(['Monthly requests at 80%'])
    } finally {
      await tx((t) => t.query(`UPDATE plans SET limits = jsonb_set(limits, '{monthly_requests}', '100000') WHERE id = 'free'`))
    }
  })
})

void getRoute
