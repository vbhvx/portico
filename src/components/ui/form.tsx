'use client'
import { createContext, useActionState, useContext, useEffect, useId, useRef } from 'react'
import { useFormStatus } from 'react-dom'
import { cn } from '@/lib/utils'
import { Button } from './button'
import type { ActionState } from '@/lib/server/action-types'

const Ctx = createContext<ActionState>(null)

/** A form bound to a server action. Shows the action's error or success message and marks the field it names. */
export function ActionForm({ action, children, className, resetOnSuccess = false, onSuccess, result }: {
  action: (prev: ActionState, fd: FormData) => Promise<ActionState>
  children: React.ReactNode
  className?: string
  resetOnSuccess?: boolean
  onSuccess?: (s: NonNullable<ActionState>) => void
  /** Extra output rendered after a successful submit (for example a token the action returned). */
  result?: (s: NonNullable<ActionState>) => React.ReactNode
}) {
  const [state, formAction] = useActionState(action, null)
  const ref = useRef<HTMLFormElement>(null)
  useEffect(() => {
    if (state?.ok) { if (resetOnSuccess) ref.current?.reset(); onSuccess?.(state) }
  }, [state, resetOnSuccess, onSuccess])
  return (
    <Ctx.Provider value={state}>
      <form ref={ref} action={formAction} className={cn('space-y-4', className)} noValidate>
        {children}
        <FormMessage />
        {state?.ok && result?.(state)}
      </form>
    </Ctx.Provider>
  )
}

export const useActionResult = () => useContext(Ctx)

export function FormMessage() {
  const s = useContext(Ctx)
  if (!s || (!s.error && !s.message)) return null
  const bad = !s.ok
  // Field errors are shown at the field; the banner only carries errors that belong to the whole form.
  if (bad && s.field) return null
  return (
    <p role={bad ? 'alert' : 'status'} className={cn('rounded-md border px-3 py-2 text-sm', bad ? 'border-deny/40 bg-deny-soft text-deny' : 'border-ok/40 bg-ok-soft text-ok')}>
      {bad ? s.error : s.message}
    </p>
  )
}

export function SubmitButton({ children, pendingLabel, ...p }: React.ComponentProps<typeof Button> & { pendingLabel?: string }) {
  const { pending } = useFormStatus()
  return <Button type="submit" {...p} disabled={pending || p.disabled}>{pending ? pendingLabel ?? 'Working...' : children}</Button>
}

const inputCls = 'block w-full rounded-md border border-line-strong bg-surface px-3 text-sm text-ink placeholder:text-muted h-10 aria-[invalid=true]:border-deny'

export function Field({ label, name, hint, children, error }: { label: string; name: string; hint?: string; children: (p: { id: string; name: string; 'aria-invalid'?: boolean; 'aria-describedby'?: string }) => React.ReactNode; error?: string }) {
  const id = useId()
  const s = useContext(Ctx)
  const err = error ?? (s && !s.ok && s.field === name ? s.error : undefined)
  const desc = [hint ? `${id}-hint` : '', err ? `${id}-err` : ''].filter(Boolean).join(' ') || undefined
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-ink">{label}</label>
      {children({ id, name, 'aria-invalid': err ? true : undefined, 'aria-describedby': desc })}
      {hint && <p id={`${id}-hint`} className="text-xs text-muted">{hint}</p>}
      {err && <p id={`${id}-err`} role="alert" className="text-xs font-medium text-deny">{err}</p>}
    </div>
  )
}

export function Input({ label, name, hint, error, className, ...p }: React.InputHTMLAttributes<HTMLInputElement> & { label: string; name: string; hint?: string; error?: string }) {
  return <Field label={label} name={name} hint={hint} error={error}>{(a) => <input {...p} {...a} className={cn(inputCls, className)} />}</Field>
}

export function Textarea({ label, name, hint, className, ...p }: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; name: string; hint?: string }) {
  return <Field label={label} name={name} hint={hint}>{(a) => <textarea {...p} {...a} className={cn(inputCls, 'h-auto min-h-24 py-2', className)} />}</Field>
}

export function Select({ label, name, hint, options, className, ...p }: React.SelectHTMLAttributes<HTMLSelectElement> & { label: string; name: string; hint?: string; options: { value: string; label: string }[] }) {
  return (
    <Field label={label} name={name} hint={hint}>
      {(a) => <select {...p} {...a} className={cn(inputCls, className)}>{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>}
    </Field>
  )
}

export function Check({ label, name, hint, ...p }: React.InputHTMLAttributes<HTMLInputElement> & { label: string; name: string; hint?: string }) {
  const id = useId()
  return (
    <div className="flex items-start gap-3">
      <input id={id} type="checkbox" name={name} {...p} className="mt-0.5 h-4 w-4 rounded border-line-strong accent-[var(--signal)]" />
      <label htmlFor={id} className="text-sm text-ink">{label}{hint && <span className="block text-xs text-muted">{hint}</span>}</label>
    </div>
  )
}
