'use client'
import Link from 'next/link'
import { useActionState } from 'react'
import { Button } from '@/components/ui/button'
import type { ActionState } from '@/lib/server/action-types'

export function VerifyBanner({ resend }: { resend: () => Promise<ActionState> }) {
  const [s, act, pending] = useActionState(async () => resend(), null as ActionState)
  return (
    <div role="status" className="border-b border-line-strong bg-signal-soft px-4 py-2 text-sm text-ink">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-1">
        <span><strong>Verify your email</strong> to create clients and keys.</span>
        <form action={act} className="flex items-center gap-3">
          <Button type="submit" variant="secondary" size="sm" disabled={pending}>Resend the link</Button>
          <Link href="/dev/mail" className="underline underline-offset-2">Open the development outbox</Link>
          {s?.message && <span className="text-ink-2">{s.message}</span>}
          {s && !s.ok && <span className="text-deny">{s.error}</span>}
        </form>
      </div>
    </div>
  )
}
