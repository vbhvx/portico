'use client'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { ActionForm, Input, Select, SubmitButton, Textarea } from '@/components/ui/form'
import { StatusCode } from '@/components/ui/misc'
import type { ActionState } from '@/lib/server/action-types'
import type { TestResult } from '@/modules/tester'

export function Tester({ action, ws, env, defaults }: { action: (p: ActionState, fd: FormData) => Promise<ActionState>; ws: string; env: string; defaults: { method: string; path: string } }) {
  const [key, setKey] = useState('')
  useEffect(() => { try { setKey(sessionStorage.getItem('portico:lastKey') ?? '') } catch {} }, [])
  return (
    <ActionForm action={action} result={(s) => {
      const r = s.data as unknown as TestResult
      return (
        <div className="mt-2 rounded-lg border border-line bg-surface p-4" aria-live="polite">
          <div className="flex flex-wrap items-center gap-3"><StatusCode status={r.status ?? 0} /><span className="text-sm text-ink-2">{r.durationMs} ms</span>{r.requestId && <Link href={`/app/w/${ws}/e/${env}/logs?q=${r.requestId.slice(0, 8)}`} className="ml-auto text-sm underline underline-offset-2">Find it in the log</Link>}</div>
          {Object.keys(r.headers).length > 0 && <dl className="mono mt-3 space-y-0.5 text-xs">{Object.entries(r.headers).map(([k, v]) => <div key={k}><dt className="inline text-ink-2">{k}: </dt><dd className="inline">{v}</dd></div>)}</dl>}
          {r.body && <pre className="mono mt-3 max-h-64 overflow-auto rounded-md bg-surface-2 p-3 text-xs">{r.body}</pre>}
        </div>
      )
    }}>
      <input type="hidden" name="ws" value={ws} /><input type="hidden" name="env" value={env} />
      <div className="grid gap-4 sm:grid-cols-[8rem_1fr]">
        <Select label="Method" name="method" defaultValue={defaults.method} options={['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'].map((m) => ({ value: m, label: m }))} />
        <Input label="Path" name="path" defaultValue={defaults.path} className="mono" required hint="Sent to the gateway under this environment, for example /v1/orders/42." />
      </div>
      <Input label="API key or access token" name="credential" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} className="mono" hint="Leave empty to test a public route or to see credential_missing. A key you just created is prefilled for this browser tab only." />
      <Textarea label="Body (optional)" name="body" rows={3} className="mono" />
      <SubmitButton pendingLabel="Sending...">Send request</SubmitButton>
    </ActionForm>
  )
}
