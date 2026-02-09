import Link from 'next/link'
import { buttonClass } from '@/components/ui/button'
import { requireWorkspace } from '@/lib/server/session'

export const metadata = { title: 'Not allowed' }

export default async function Forbidden({ params, searchParams }: { params: Promise<{ ws: string }>; searchParams: Promise<{ need?: string }> }) {
  const { ws } = await params
  const { need } = await searchParams
  const { ctx } = await requireWorkspace(ws)
  return (
    <div className="max-w-lg py-10">
      <h1 className="text-2xl font-semibold tracking-tight">Your role cannot open this page</h1>
      <p className="mt-2 text-ink-2">You are a <strong className="text-ink">{ctx.role}</strong> in {ctx.workspace.name}{need ? <>, and this needs permission to <span className="mono">{need}</span></> : ''}. Ask an owner or admin if you need access.</p>
      <Link href={`/app/w/${ws}/e/production/dashboard`} className={buttonClass('primary', 'md', 'mt-6')}>Back to the dashboard</Link>
    </div>
  )
}
