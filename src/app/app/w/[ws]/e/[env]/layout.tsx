import { ConfigBadge } from '@/components/app/config-badge'
import { StatusPill } from '@/components/ui/misc'
import { requireEnv } from '@/lib/server/session'
import { propagationFor } from '@/modules/config/sync'

export default async function EnvLayout({ children, params }: { children: React.ReactNode; params: Promise<{ ws: string; env: string }> }) {
  const { ws, env } = await params
  const { ctx } = await requireEnv(ws, env)
  const p = await propagationFor(ctx.env.id)
  return (
    <>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-2 text-sm text-ink-2">
        <span>{ctx.workspace.name} <span aria-hidden="true">/</span> {ctx.env.name} {ctx.workspace.status !== 'active' && <StatusPill tone="warn">Workspace {ctx.workspace.status}</StatusPill>}</span>
        <ConfigBadge ws={ws} env={env} initial={{ version: ctx.env.configVersion, ...p }} />
      </div>
      {children}
    </>
  )
}
