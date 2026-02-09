import { DangerAction } from '@/components/app/danger'
import { KeyRevealForm } from '@/components/app/key-reveal'
import { ActionForm, Input, SubmitButton } from '@/components/ui/form'
import { Mono, PageHeader, StatusPill, Surface } from '@/components/ui/misc'
import { Table, Td, Th, THead, Tr } from '@/components/ui/table'
import { TOKEN_SCOPES, can } from '@/modules/workspaces/rbac'
import { requireAuth } from '@/lib/server/session'
import { timeAgo } from '@/lib/utils'
import { hasRecentAuth, listSessions } from '@/modules/identity'
import { mfaStatus } from '@/modules/identity/mfa'
import { listTokens } from '@/modules/tokens'
import { listWorkspacesForUser } from '@/modules/workspaces'
import { changeEmailAction, changePasswordAction, confirmTotpAction, createTokenAction, disableTotpAction, emailOtpAction, reauthAction, regenCodesAction, revokeOthersAction, revokeSessionAction, revokeTokenAction, startTotpAction } from './actions'
import { RecoveryCodes, TotpSetup } from './security-forms'

export const metadata = { title: 'Security' }
export const dynamic = 'force-dynamic'

export default async function Security() {
  const { user, session } = await requireAuth({ next: '/app/account/security' })
  const [mfa, sessions, workspaces] = await Promise.all([mfaStatus(user.id), listSessions(user.id, session.id), listWorkspacesForUser(user.id)])
  const ws = workspaces.find((w) => w.id === user.lastWorkspaceId && can(w.role, 'tokens.manage')) ?? workspaces.find((w) => can(w.role, 'tokens.manage'))
  const tokens = ws ? await listTokens(ws.id) : []
  const recent = hasRecentAuth(session)
  return (
    <>
      <PageHeader title="Security" sub="Two-factor sign-in, password, sessions and management API tokens." />
      <div className="grid gap-6 lg:grid-cols-2">
        <Surface className="p-5">
          <h2 className="font-medium">Two-factor sign-in</h2>
          <p className="mt-1 text-sm text-ink-2">After your password you are asked for an authenticator code, an emailed code, or a recovery code.</p>
          <div className="mt-4 space-y-5">
            <div>
              <p className="mb-2 flex items-center gap-2 text-sm font-medium">Authenticator app {mfa.totp ? <StatusPill tone="ok">on</StatusPill> : <StatusPill>off</StatusPill>}</p>
              {mfa.totp ? (
                <div className="space-y-3"><p className="text-sm text-ink-2">{mfa.recoveryRemaining} recovery codes left.</p>
                  <ActionForm action={regenCodesAction} result={(s) => <RecoveryCodes codes={(s.data?.codes as string[]) ?? []} />}>
                    <details className="rounded-md border border-line"><summary className="cursor-pointer px-3 py-1.5 text-sm">Generate new recovery codes</summary><div className="space-y-3 border-t border-line p-3"><Input label="Your password" name="password" type="password" required /><SubmitButton variant="secondary" size="sm">Generate</SubmitButton></div></details>
                  </ActionForm>
                  <DangerAction action={disableTotpAction} label="Turn off authenticator app" title="Turn off the authenticator app" description="Recovery codes are deleted too." /></div>
              ) : <TotpSetup start={startTotpAction} confirm={confirmTotpAction} />}
            </div>
            <div>
              <p className="mb-2 flex items-center gap-2 text-sm font-medium">Emailed code {mfa.emailOtp ? <StatusPill tone="ok">on</StatusPill> : <StatusPill>off</StatusPill>}</p>
              <ActionForm action={emailOtpAction}><input type="hidden" name="enabled" value={mfa.emailOtp ? '0' : '1'} /><SubmitButton variant="secondary" size="sm">{mfa.emailOtp ? 'Turn off' : 'Turn on'}</SubmitButton></ActionForm>
            </div>
          </div>
        </Surface>

        <div className="space-y-6">
          <Surface className="p-5">
            <h2 className="mb-3 font-medium">Change password</h2>
            <ActionForm action={changePasswordAction}>
              <Input label="Current password" name="current" type="password" autoComplete="current-password" required />
              <Input label="New password" name="next" type="password" autoComplete="new-password" required minLength={8} />
              <Input label="Repeat it" name="confirm" type="password" autoComplete="new-password" required />
              <SubmitButton variant="secondary">Change password</SubmitButton>
            </ActionForm>
          </Surface>
          <Surface className="p-5">
            <h2 className="font-medium">Change email</h2>
            <p className="mt-1 text-sm text-ink-2">Needs your password, and a sign-in within the last 10 minutes. {recent ? <StatusPill tone="ok">recent sign-in</StatusPill> : <StatusPill tone="warn">confirm below first</StatusPill>}</p>
            {!recent && <ActionForm action={reauthAction} className="mt-3"><Input label="Password" name="password" type="password" required /><SubmitButton variant="secondary" size="sm">Confirm it is me</SubmitButton></ActionForm>}
            <ActionForm action={changeEmailAction} className="mt-3"><Input label="New email" name="email" type="email" required /><Input label="Password" name="password" type="password" required /><SubmitButton variant="secondary">Send confirmation</SubmitButton></ActionForm>
          </Surface>
        </div>
      </div>

      <section className="mt-10" aria-labelledby="sessions">
        <div className="mb-2 flex items-center justify-between"><h2 id="sessions" className="font-medium">Sessions</h2>{sessions.length > 1 && <ActionForm action={revokeOthersAction} className="space-y-0"><SubmitButton variant="secondary" size="sm">Sign out everywhere else</SubmitButton></ActionForm>}</div>
        <Table><THead><Th>Device</Th><Th>IP</Th><Th>Signed in</Th><Th>Last active</Th><Th><span className="sr-only">Actions</span></Th></THead>
          <tbody>{sessions.map((s) => <Tr key={s.id}><Td label="Device" className="max-w-xs truncate">{s.userAgent ?? 'Unknown'} {s.current && <StatusPill tone="ok">this one</StatusPill>}</Td><Td label="IP" className="mono">{s.ip ?? ''}</Td><Td label="Signed in" className="text-ink-2">{timeAgo(s.createdAt)}</Td><Td label="Last active" className="text-ink-2">{timeAgo(s.lastSeenAt)}</Td><Td className="text-right">{!s.current && <ActionForm action={revokeSessionAction} className="space-y-0"><input type="hidden" name="id" value={s.id} /><SubmitButton variant="ghost" size="sm">Revoke</SubmitButton></ActionForm>}</Td></Tr>)}</tbody></Table>
      </section>

      <section className="mt-10" aria-labelledby="tokens">
        <h2 id="tokens" className="font-medium">Management API tokens</h2>
        {!ws ? <p className="mt-2 text-sm text-ink-2">Only owners and admins can create tokens.</p> : (
          <>
            <p className="mt-1 text-sm text-ink-2">For {ws.name}. Tokens call <Mono>/api/v1</Mono> with the scopes you pick. See the <a href="/docs/management-api" className="underline">Management API docs</a>.</p>
            {tokens.length > 0 && <div className="mt-3"><Table><THead><Th>Name</Th><Th>Token</Th><Th>Scopes</Th><Th>Last used</Th><Th><span className="sr-only">Actions</span></Th></THead>
              <tbody>{tokens.map((t) => <Tr key={t.id}><Td label="Name">{t.name}</Td><Td label="Token"><Mono>pmt_{t.prefix}_...{t.last4}</Mono></Td><Td label="Scopes" className="mono text-xs">{t.scopes.join(' ')}</Td><Td label="Last used" className="text-ink-2">{t.revokedAt ? <StatusPill tone="deny">revoked</StatusPill> : t.lastUsedAt ? timeAgo(t.lastUsedAt) : 'never'}</Td><Td className="text-right">{!t.revokedAt && <DangerAction action={revokeTokenAction} label="Revoke" title="Revoke this token" description="Automation using it stops working immediately." fields={{ ws: ws.slug, id: t.id }} />}</Td></Tr>)}</tbody></Table></div>}
            <Surface className="mt-4 max-w-2xl p-5">
              <KeyRevealForm action={createTokenAction} title="Your new token">
                <input type="hidden" name="ws" value={ws.slug} />
                <Input label="Name" name="name" required placeholder="ci pipeline" />
                <fieldset><legend className="mb-2 text-sm font-medium">Scopes</legend><div className="flex flex-wrap gap-x-5 gap-y-2">{TOKEN_SCOPES.map((s) => <label key={s} className="flex items-center gap-2 text-sm"><input type="checkbox" name="scopes" value={s} defaultChecked={s === 'config:read'} className="accent-[var(--signal)]" /><span className="mono">{s}</span></label>)}</div></fieldset>
                <Input label="Expires in (days, optional)" name="days" type="number" min={1} max={365} />
                <SubmitButton>Create token</SubmitButton>
              </KeyRevealForm>
            </Surface>
          </>
        )}
      </section>
    </>
  )
}
