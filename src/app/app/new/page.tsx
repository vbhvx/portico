import { redirect } from 'next/navigation'
import { ActionForm, Input, SubmitButton } from '@/components/ui/form'
import { PageHeader } from '@/components/ui/misc'
import { run, str, type ActionState } from '@/lib/server/actions'
import { actionUser, requireAuth } from '@/lib/server/session'
import { createWorkspace } from '@/modules/workspaces'

export const metadata = { title: 'New workspace' }

async function create(_p: ActionState, fd: FormData): Promise<ActionState> {
  'use server'
  return run(async () => {
    const { user, meta } = await actionUser()
    const w = await createWorkspace(user.id, { name: str(fd, 'name'), slug: str(fd, 'slug') || undefined, planId: 'free' }, { ip: meta.ip })
    redirect(`/app/w/${w.slug}/e/production/dashboard`)
  })
}

export default async function NewWorkspace() {
  await requireAuth()
  return (
    <div className="max-w-lg">
      <PageHeader title="New workspace" sub="Starts on the Free plan with a production and a staging environment." />
      <ActionForm action={create}>
        <Input label="Name" name="name" required />
        <Input label="Address" name="slug" hint="Optional. Lowercase letters, numbers and hyphens; defaults to the name." />
        <SubmitButton>Create workspace</SubmitButton>
      </ActionForm>
    </div>
  )
}
