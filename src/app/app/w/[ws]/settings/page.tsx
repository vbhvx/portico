import { DangerAction } from '@/components/app/danger'
import { ActionForm, Input, SubmitButton } from '@/components/ui/form'
import { Dl, PageHeader, Surface } from '@/components/ui/misc'
import { requireWorkspace } from '@/lib/server/session'
import { deleteWorkspaceAction, renameAction } from './actions'

export const metadata = { title: 'Workspace settings' }
export const dynamic = 'force-dynamic'

export default async function WorkspaceSettings({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params
  const { ctx } = await requireWorkspace(ws, 'workspace.settings', 'settings')
  return (
    <>
      <PageHeader title="Workspace settings" />
      <div className="max-w-xl space-y-6">
        <Surface className="p-5">
          <ActionForm action={renameAction}><input type="hidden" name="ws" value={ws} /><Input label="Workspace name" name="name" defaultValue={ctx.workspace.name} required /><SubmitButton variant="secondary">Save</SubmitButton></ActionForm>
        </Surface>
        <Surface className="p-5"><Dl items={[['Address', ctx.workspace.slug], ['Plan', ctx.workspace.planId], ['Created', ctx.workspace.createdAt.toISOString().slice(0, 10)], ['Your role', ctx.role]]} /></Surface>
        {ctx.role === 'owner' && <DangerAction action={deleteWorkspaceAction} label="Delete workspace" title={`Delete ${ctx.workspace.name}`} description="Removes both environments, every route, client and key, and the request logs. Gateways stop serving it within 5 seconds. This cannot be undone." typeName={ctx.workspace.name} fields={{ ws }} />}
      </div>
    </>
  )
}
