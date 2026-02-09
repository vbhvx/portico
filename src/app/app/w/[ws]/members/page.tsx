import { DangerAction } from '@/components/app/danger'
import { ActionForm, Input, Select, SubmitButton } from '@/components/ui/form'
import { PageHeader, StatusPill, Surface } from '@/components/ui/misc'
import { Table, Td, Th, THead, Tr } from '@/components/ui/table'
import { requireWorkspace } from '@/lib/server/session'
import { formatTs } from '@/lib/utils'
import { listInvitations, listMembers } from '@/modules/workspaces'
import { can } from '@/modules/workspaces/rbac'
import { inviteAction, removeAction, revokeInviteAction, roleAction, transferAction } from './actions'

export const metadata = { title: 'Members' }
export const dynamic = 'force-dynamic'

const ROLE_HELP = 'Owner: billing and deletion. Admin: routes, clients, limits, members. Developer: reads logs and changes staging. Viewer: read-only.'

export default async function Members({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params
  const { ctx, user } = await requireWorkspace(ws, undefined, 'members')
  const [members, invites] = await Promise.all([listMembers(ctx.workspace.id), listInvitations(ctx.workspace.id)])
  const manage = can(ctx.role, 'members.manage')
  const h = <input type="hidden" name="ws" value={ws} />
  return (
    <>
      <PageHeader title="Members" sub={ROLE_HELP} />
      <Table><THead><Th>Name</Th><Th>Email</Th><Th>Role</Th><Th>Joined</Th><Th><span className="sr-only">Actions</span></Th></THead>
        <tbody>{members.map((m) => (
          <Tr key={m.userId}>
            <Td label="Name" className="font-medium">{m.name}{m.userId === user.id && <span className="ml-2 text-xs text-muted">you</span>}</Td><Td label="Email" className="text-ink-2">{m.email}</Td>
            <Td label="Role">{manage && m.role !== 'owner' && m.userId !== user.id && (ctx.role === 'owner' || m.role !== 'admin') ? (
              <ActionForm action={roleAction} className="flex items-center gap-2 space-y-0">{h}<input type="hidden" name="user_id" value={m.userId} />
                <select name="role" defaultValue={m.role} aria-label={`Role for ${m.name}`} className="h-8 rounded border border-line-strong bg-surface px-2 text-sm">{(ctx.role === 'owner' ? ['admin', 'developer', 'viewer'] : ['developer', 'viewer']).map((r) => <option key={r}>{r}</option>)}</select>
                <SubmitButton variant="ghost" size="sm">Change</SubmitButton></ActionForm>
            ) : <StatusPill tone={m.role === 'owner' ? 'signal' : 'neutral'}>{m.role}</StatusPill>}</Td>
            <Td label="Joined" className="text-ink-2">{formatTs(m.joinedAt).split(',')[0]}</Td>
            <Td className="text-right">{m.userId === user.id && m.role !== 'owner' ? <DangerAction action={removeAction} label="Leave" title="Leave this workspace" description="You lose access immediately." fields={{ ws, user_id: m.userId }} /> : manage && m.role !== 'owner' && (ctx.role === 'owner' || m.role !== 'admin') ? <DangerAction action={removeAction} label="Remove" title={`Remove ${m.name}`} description="They lose access immediately." fields={{ ws, user_id: m.userId }} /> : null}</Td>
          </Tr>))}</tbody></Table>

      {manage && (
        <Surface className="mt-8 p-5">
          <h2 className="mb-3 font-medium">Invite someone</h2>
          <ActionForm action={inviteAction} resetOnSuccess>{h}
            <div className="grid gap-4 sm:grid-cols-[1fr_12rem]"><Input label="Email" name="email" type="email" required /><Select label="Role" name="role" defaultValue="developer" options={(ctx.role === 'owner' ? ['admin', 'developer', 'viewer'] : ['developer', 'viewer']).map((r) => ({ value: r, label: r }))} /></div>
            <SubmitButton>Send invitation</SubmitButton></ActionForm>
        </Surface>
      )}
      {invites.length > 0 && (
        <section className="mt-8"><h2 className="mb-2 font-medium">Pending invitations</h2>
          <Table><THead><Th>Email</Th><Th>Role</Th><Th>Expires</Th><Th><span className="sr-only">Actions</span></Th></THead>
            <tbody>{invites.map((i) => <Tr key={i.id}><Td label="Email">{i.email}</Td><Td label="Role">{i.role}</Td><Td label="Expires" className="text-ink-2">{formatTs(i.expiresAt).split(',')[0]}</Td><Td className="text-right">{manage && <ActionForm action={revokeInviteAction} className="space-y-0">{h}<input type="hidden" name="id" value={i.id} /><SubmitButton variant="ghost" size="sm">Revoke</SubmitButton></ActionForm>}</Td></Tr>)}</tbody></Table></section>
      )}
      {ctx.role === 'owner' && members.length > 1 && (
        <div className="mt-8"><DangerAction action={transferAction} label="Transfer ownership" title="Transfer ownership" description="Pick the new owner. You become an admin. Asks for your password." fields={{ ws }} submitLabel="Transfer" extra={<Select label="New owner" name="user_id" options={members.filter((m) => m.userId !== user.id).map((m) => ({ value: m.userId, label: `${m.name} (${m.email})` }))} />} /></div>
      )}
    </>
  )
}
