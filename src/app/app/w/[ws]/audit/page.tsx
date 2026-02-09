import { Mono, PageHeader, EmptyState } from '@/components/ui/misc'
import { Table, Td, Th, THead, Tr } from '@/components/ui/table'
import { requireWorkspace } from '@/lib/server/session'
import { formatTs } from '@/lib/utils'
import { listAudit } from '@/modules/audit'

export const metadata = { title: 'Audit log' }
export const dynamic = 'force-dynamic'

export default async function Audit({ params, searchParams }: { params: Promise<{ ws: string }>; searchParams: Promise<{ action?: string }> }) {
  const { ws } = await params
  const { action } = await searchParams
  const { ctx } = await requireWorkspace(ws, 'audit.read', 'audit')
  const rows = await listAudit(ctx.workspace.id, { action: action || undefined, limit: 200 })
  return (
    <>
      <PageHeader title="Audit log" sub="Every configuration, key and membership change, written in the same transaction as the change.">
        <form method="get" className="flex gap-2"><input name="action" defaultValue={action ?? ''} placeholder="Filter, e.g. key." aria-label="Filter by action prefix" className="mono h-10 rounded-md border border-line-strong bg-surface px-3 text-sm" /><button className="h-10 rounded-md border border-line-strong bg-surface px-4 text-sm font-medium hover:bg-surface-2">Filter</button></form>
      </PageHeader>
      {rows.length === 0 ? <EmptyState title="Nothing recorded">No entries match.</EmptyState> : (
        <Table><THead><Th>Time (UTC)</Th><Th>Who</Th><Th>Action</Th><Th>Target</Th><Th>Detail</Th></THead>
          <tbody>{rows.map((r) => (
            <Tr key={r.id}><Td label="Time" className="whitespace-nowrap text-ink-2">{formatTs(r.createdAt)}</Td><Td label="Who">{r.actor ?? 'system'}</Td><Td label="Action"><Mono>{r.action}</Mono></Td><Td label="Target" className="text-ink-2">{r.targetType ?? ''}</Td>
              <Td label="Detail">{r.diff ? <details><summary className="cursor-pointer text-sm text-ink-2">Show</summary><pre className="mono mt-1 max-w-md overflow-auto rounded bg-surface-2 p-2 text-xs">{JSON.stringify(r.diff, null, 2)}</pre></details> : null}</Td></Tr>))}</tbody></Table>
      )}
    </>
  )
}
