'use client'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { ActionForm, Input, SubmitButton } from '@/components/ui/form'
import { CopyButton } from '@/components/ui/copy-button'
import type { ActionState } from '@/lib/server/action-types'

export function RecoveryCodes({ codes }: { codes: string[] }) {
  return (
    <div className="mt-3 rounded-md border border-line-strong bg-bg p-3">
      <p className="text-sm font-medium">Recovery codes. Shown once.</p>
      <ul className="mono mt-2 grid grid-cols-2 gap-1 text-sm">{codes.map((c) => <li key={c}>{c}</li>)}</ul>
      <div className="mt-3"><CopyButton value={codes.join('\n')} label="Copy all" /></div>
    </div>
  )
}

export function TotpSetup({ start, confirm }: { start: () => Promise<ActionState>; confirm: (p: ActionState, fd: FormData) => Promise<ActionState> }) {
  const [setup, setSetup] = useState<{ secret: string; qr: string } | null>(null)
  const [err, setErr] = useState<string | null>(null)
  if (!setup) return (
    <div><Button variant="secondary" onClick={async () => { const r = await start(); if (r?.ok) setSetup({ secret: String(r.data?.secret), qr: String(r.data?.qr) }); else setErr(r?.error ?? 'Could not start') }}>Set up an authenticator app</Button>{err && <p role="alert" className="mt-2 text-sm text-deny">{err}</p>}</div>
  )
  return (
    <div className="space-y-3">
      <p className="text-sm text-ink-2">Scan this with an authenticator app, or enter the key by hand. Then type the 6-digit code it shows.</p>
      <img src={setup.qr} alt="QR code for the authenticator app" width={176} height={176} className="rounded-md border border-line bg-white p-1" />
      <p className="mono text-sm break-all">Key: {setup.secret}</p>
      <ActionForm action={confirm} result={(s) => <RecoveryCodes codes={(s.data?.codes as string[]) ?? []} />}>
        <Input label="6-digit code" name="code" inputMode="numeric" autoComplete="one-time-code" required />
        <SubmitButton>Turn on</SubmitButton>
      </ActionForm>
    </div>
  )
}
