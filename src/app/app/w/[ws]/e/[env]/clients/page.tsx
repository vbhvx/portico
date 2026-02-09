import Link from 'next/link'
import { DangerAction } from '@/components/app/danger'
import { KeyRevealForm } from '@/components/app/key-reveal'
import { Check, Input, Select, SubmitButton } from '@/components/ui/form'
import { EmptyState, Mono, PageHeader, StatusPill, Surface } from '@/components/ui/misc'
import { Table, Td, Th, THead, Tr } from '@/components/ui/table'
import { requireEnv } from '@/lib/server/session'
import { timeAgo } from '@/lib/utils'
import { listClients } from '@/modules/config/clients'
import { can } from '@/modules/workspaces/rbac'
import { createClientAction, revokeAllKeysAction } from './actions'

export const metadata = { title: 'Clients' }
export const dynamic = 'force-dynamic'

const TONE = { active: 'ok', suspended: 'warn', revoked: 'deny' } as const

export default async function Clients({ params }: { params: Promise<{ ws: string; env: string }> }) {
  const { ws, env } = await params
  const { ctx, user } = await requireEnv(ws, env, 'config.read', 'clients')
  const rows = await listClients(ctx.env.id)
  const canWrite = can(ctx.role, 'clients.write', ctx.env.kind)
  const base = `/app/w/${ws}/e/${env}`
  return (
    <>
      <PageHeader title="Clients" sub="A client is one caller: an app, a partner, a job. It holds scopes and a plan tier, and owns the keys it uses." />
      {rows.length === 0 ? <EmptyState title="No clients yet">Create a client, give it the scopes your routes need, and issue its first key.</EmptyState> : (
        <Table>
          <THead><Th>Client</Th><Th>Scopes</Th><Th>Tier</Th><Th>Active keys</Th><Th>Last used</Th><Th>Status</Th></THead>
          <tbody>{rows.map((c) => (
            <Tr key={c.id}>
              <Td label="Client"><Link href={`${base}/clients/${c.id}`} className="font-medium underline-offset-2 hover:underline">{c.name}</Link></Td>
              <Td label="Scopes">{c.scopes.length ? <Mono>{c.scopes.join(' ')}</Mono> : <span className="text-muted">none</span>}</Td>
              <Td label="Tier">{c.planTier}</Td>
              <Td label="Active keys" className="tabular-nums">{c.activeKeys}</Td>
              <Td label="Last used">{c.lastUsedAt ? timeAgo(c.lastUsedAt) : <span className="text-muted">never</span>}</Td>
              <Td label="Status"><StatusPill tone={TONE[c.status]}>{c.status}</StatusPill></Td>
            </Tr>))}</tbody>
        </Table>
      )}
      {canWrite ? (
        <Surface className="mt-8 p-5">
          <h2 className="mb-1 font-medium">New client</h2>
          {!user.emailVerified && <p role="alert" className="mb-3 rounded-md border border-line-strong bg-signal-soft/60 px-3 py-2 text-sm">Verify your email before creating clients and keys. The banner at the top has a resend button.</p>}
          <KeyRevealForm action={createClientAction} title="Your first key">
            <input type="hidden" name="ws" value={ws} /><input type="hidden" name="env" value={env} />
            <div className="grid gap-4 sm:grid-cols-2">
              <Input label="Name" name="name" required placeholder="mobile-app" />
              <Select label="Plan tier" name="plan_tier" hint="Multiplies the plan's rate ceiling: standard x1, premium x10, internal x100." options={[{ value: 'standard', label: 'Standard' }, { value: 'premium', label: 'Premium' }, { value: 'internal', label: 'Internal' }]} />
            </div>
            <Input label="Scopes" name="scopes" placeholder="orders:read orders:write" hint="Separate with spaces or commas. orders:* grants a namespace; * grants everything." className="mono" />
            <Check name="issue_key" label="Issue a first key now" defaultChecked />
            <SubmitButton pendingLabel="Creating...">Create client</SubmitButton>
          </KeyRevealForm>
        </Surface>
      ) : <p className="mt-6 text-sm text-ink-2">Your role is read-only here{ctx.role === 'developer' ? ': developers change staging only' : ''}.</p>}
      {(ctx.role === 'owner' || ctx.role === 'admin') && rows.length > 0 && (
        <div className="mt-8"><DangerAction action={revokeAllKeysAction} label="Revoke all keys in this environment" title={`Revoke every key in ${env}`} description="Every client in this environment is locked out until you issue new keys. Asks for your password, and again if you signed in more than 10 minutes ago." typeName={env} fields={{ ws, env }} submitLabel="Revoke all keys" /></div>
      )}
    </>
  )
}
