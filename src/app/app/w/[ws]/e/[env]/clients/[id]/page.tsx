import Link from 'next/link'
import { notFound } from 'next/navigation'
import { DangerAction } from '@/components/app/danger'
import { KeyRevealForm } from '@/components/app/key-reveal'
import { ActionForm, Input, Select, SubmitButton } from '@/components/ui/form'
import { Mono, PageHeader, ReasonBadge, StatusCode as StatCode, StatusPill, Surface } from '@/components/ui/misc'
import { Table, Td, Th, THead, Tr } from '@/components/ui/table'
import { isDomainError } from '@/lib/errors'
import { requireEnv } from '@/lib/server/session'
import { timeAgo } from '@/lib/utils'
import { getClient, listKeys } from '@/modules/config/clients'
import { queryLogs } from '@/modules/analytics'
import { can } from '@/modules/workspaces/rbac'
import { exchangeTokenAction, issueKeyAction, revokeKeyAction, rotateKeyAction, setStatusAction, updateClientAction } from '../actions'

export const metadata = { title: 'Client' }
export const dynamic = 'force-dynamic'

const KEYTONE = { active: 'ok', rotating: 'signal', revoked: 'deny', expired: 'warn' } as const
const CTONE = { active: 'ok', suspended: 'warn', revoked: 'deny' } as const

export default async function ClientPage({ params }: { params: Promise<{ ws: string; env: string; id: string }> }) {
  const { ws, env, id } = await params
  const { ctx } = await requireEnv(ws, env, 'config.read', 'clients')
  const client = await getClient(ctx.env.id, id).catch((e) => { if (isDomainError(e)) notFound(); throw e })
  const [keys, recent] = await Promise.all([listKeys(ctx.env.id, id), queryLogs(ctx.env.id, { clientId: id, limit: 6, from: new Date(Date.now() - 7 * 86_400_000) })])
  const canWrite = can(ctx.role, 'clients.write', ctx.env.kind)
  const base = `/app/w/${ws}/e/${env}`
  const h = <><input type="hidden" name="ws" value={ws} /><input type="hidden" name="env" value={env} /><input type="hidden" name="id" value={id} /></>
  return (
    <>
      <p className="mb-2 text-sm"><Link href={`${base}/clients`} className="text-ink-2 underline underline-offset-2">Clients</Link> / {client.name}</p>
      <PageHeader title={client.name} sub={<>Tier {client.planTier}. Scopes: {client.scopes.length ? <Mono>{client.scopes.join(' ')}</Mono> : 'none'}</>}>
        <StatusPill tone={CTONE[client.status]}>{client.status}</StatusPill>
        {canWrite && client.status === 'active' && <ActionForm action={setStatusAction} className="space-y-0">{h}<input type="hidden" name="status" value="suspended" /><SubmitButton variant="secondary">Suspend</SubmitButton></ActionForm>}
        {canWrite && client.status === 'suspended' && <ActionForm action={setStatusAction} className="space-y-0">{h}<input type="hidden" name="status" value="active" /><SubmitButton variant="secondary">Reactivate</SubmitButton></ActionForm>}
      </PageHeader>

      <section aria-labelledby="keys" className="mb-8">
        <div className="mb-2 flex items-center justify-between"><h2 id="keys" className="font-medium">Keys</h2></div>
        {keys.length === 0 ? <Surface className="p-4 text-sm text-ink-2">No keys yet.</Surface> : (
          <Table>
            <THead><Th>Key</Th><Th>State</Th><Th>Created</Th><Th>Last used</Th><Th><span className="sr-only">Actions</span></Th></THead>
            <tbody>{keys.map((k) => (
              <Tr key={k.id}>
                <Td label="Key"><Mono>pk_live_{k.prefix}_...{k.last4}</Mono>{k.label && <span className="ml-2 text-ink-2">{k.label}</span>}</Td>
                <Td label="State"><StatusPill tone={KEYTONE[k.state]}>{k.state === 'rotating' ? `rotating out, until ${k.graceUntil ? new Date(k.graceUntil).toISOString().slice(11, 16) + ' UTC' : ''}` : k.state}</StatusPill></Td>
                <Td label="Created">{timeAgo(k.createdAt)}</Td>
                <Td label="Last used">{k.lastUsedAt ? timeAgo(k.lastUsedAt) : <span className="text-muted">never</span>}</Td>
                <Td className="text-right">
                  {canWrite && k.state === 'active' && (
                    <div className="flex flex-wrap justify-end gap-2">
                      <KeyRevealForm action={rotateKeyAction} title="Replacement key" className="flex items-end gap-2 space-y-0">
                        {h}<input type="hidden" name="key_id" value={k.id} />
                        <label className="text-xs text-ink-2">Overlap (min)<input name="grace_minutes" type="number" min={0} max={1440} defaultValue={15} className="ml-1 h-8 w-16 rounded border border-line-strong bg-surface px-2 text-sm text-ink" /></label>
                        <SubmitButton variant="secondary" size="sm">Rotate</SubmitButton>
                      </KeyRevealForm>
                      <DangerAction action={revokeKeyAction} label="Revoke" title="Revoke this key" description="It stops working within 5 seconds. This cannot be undone." fields={{ ws, env, id, key_id: k.id }} />
                    </div>
                  )}
                </Td>
              </Tr>))}</tbody>
          </Table>
        )}
        {canWrite && client.status !== 'revoked' && (
          <Surface className="mt-3 p-4">
            <KeyRevealForm action={issueKeyAction} className="flex flex-wrap items-end gap-3 space-y-0">
              {h}<div className="w-56"><Input label="Label (optional)" name="label" placeholder="ci pipeline" /></div><SubmitButton pendingLabel="Issuing...">Issue a new key</SubmitButton>
            </KeyRevealForm>
          </Surface>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        {canWrite && (
          <Surface className="p-5">
            <h2 className="mb-4 font-medium">Settings</h2>
            <ActionForm action={updateClientAction}>
              {h}
              <Input label="Name" name="name" defaultValue={client.name} required />
              <Select label="Plan tier" name="plan_tier" defaultValue={client.planTier} options={[{ value: 'standard', label: 'Standard' }, { value: 'premium', label: 'Premium' }, { value: 'internal', label: 'Internal' }]} />
              <Input label="Scopes" name="scopes" defaultValue={client.scopes.join(' ')} className="mono" hint="Separate with spaces or commas." />
              <SubmitButton variant="secondary">Save changes</SubmitButton>
            </ActionForm>
          </Surface>
        )}
        <Surface className="p-5">
          <h2 className="mb-1 font-medium">Exchange a key for an access token</h2>
          <p className="mb-4 text-sm text-ink-2">Tokens last 15 minutes and carry the scopes you ask for, at most the client&apos;s own. Paste one of this client&apos;s keys.</p>
          <ActionForm action={exchangeTokenAction} result={(s) => <textarea readOnly rows={4} value={String(s.data?.token ?? '')} aria-label="Access token" className="mono w-full rounded-md border border-line-strong bg-bg p-2 text-xs" />}>
            <Input label="API key" name="key" type="password" autoComplete="off" required className="mono" placeholder="pk_live_..." />
            <Input label="Scope (optional)" name="scope" placeholder="orders:read" className="mono" />
            <SubmitButton variant="secondary">Exchange</SubmitButton>
          </ActionForm>
        </Surface>
      </div>

      <section aria-labelledby="recent" className="mt-8">
        <h2 id="recent" className="mb-2 font-medium">Recent requests</h2>
        {recent.data.length === 0 ? <Surface className="p-4 text-sm text-ink-2">No requests from this client in the last 7 days.</Surface> : (
          <Table><THead><Th>When</Th><Th>Request</Th><Th>Status</Th><Th>Decision</Th></THead>
            <tbody>{recent.data.map((l) => <Tr key={l.id}><Td label="When">{timeAgo(l.ts)}</Td><Td label="Request"><Link href={`${base}/logs/${l.id}`} className="mono hover:underline">{l.method} {l.pathTemplate}</Link></Td><Td label="Status"><StatCode status={l.status} /></Td><Td label="Decision"><ReasonBadge decision={l.decision} reason={l.reason} /></Td></Tr>)}</tbody></Table>
        )}
        <Link href={`${base}/logs?client=${id}`} className="mt-2 inline-block text-sm underline underline-offset-2">Filter the log to this client</Link>
      </section>

      {canWrite && client.status !== 'revoked' && (
        <div className="mt-8"><DangerAction action={setStatusAction} label="Revoke client" title={`Revoke ${client.name}`} description="Revokes the client and every one of its keys for good. A revoked client cannot be brought back; create a new one instead." typeName={client.name} fields={{ ws, env, id, status: 'revoked', expected: client.name }} /></div>
      )}
    </>
  )
}
