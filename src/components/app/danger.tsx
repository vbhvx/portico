'use client'
import { ActionForm, Input, SubmitButton } from '@/components/ui/form'
import type { ActionState } from '@/lib/server/action-types'

/** A destructive action behind a disclosure: the password again, and optionally the exact name typed back. */
export function DangerAction({ action, label, title, description, typeName, fields = {}, submitLabel, extra }: {
  action: (p: ActionState, fd: FormData) => Promise<ActionState>
  label: string
  title: string
  description: string
  typeName?: string
  fields?: Record<string, string>
  submitLabel?: string
  extra?: React.ReactNode
}) {
  return (
    <details className="group rounded-md border border-deny/30">
      <summary className="cursor-pointer list-none rounded-md px-3 py-1.5 text-sm font-medium text-deny hover:bg-deny-soft [&::-webkit-details-marker]:hidden">{label}</summary>
      <div className="border-t border-deny/30 p-4">
        <p className="font-medium">{title}</p>
        <p className="mt-1 text-sm text-ink-2">{description}</p>
        <ActionForm action={action} className="mt-4">
          {Object.entries(fields).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
          {extra}
          {typeName !== undefined && <Input label={`Type ${typeName} to confirm`} name="confirmName" autoComplete="off" required />}
          <Input label="Your password" name="password" type="password" autoComplete="current-password" required />
          <SubmitButton variant="danger" pendingLabel="Working...">{submitLabel ?? label}</SubmitButton>
        </ActionForm>
      </div>
    </details>
  )
}
