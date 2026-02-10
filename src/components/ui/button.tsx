import Link from 'next/link'
import { cn } from '@/lib/utils'

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'signal'
const base = 'inline-flex items-center justify-center gap-2 rounded-md text-sm font-medium transition-colors select-none disabled:opacity-50 disabled:pointer-events-none whitespace-nowrap'
const sizes = { sm: 'h-8 px-3', md: 'h-10 px-4', lg: 'h-12 px-6 text-base' }
const variants: Record<Variant, string> = {
  primary: 'bg-ink text-bg hover:bg-ink-2',
  secondary: 'bg-surface text-ink border border-line-strong hover:bg-surface-2',
  ghost: 'text-ink-2 hover:bg-surface-2 hover:text-ink',
  danger: 'bg-deny text-white hover:opacity-90',
  signal: 'bg-signal text-signal-ink hover:opacity-90',
}

export const buttonClass = (variant: Variant = 'primary', size: keyof typeof sizes = 'md', extra?: string) => cn(base, sizes[size], variants[variant], extra)

export function Button({ variant = 'primary', size = 'md', className, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: keyof typeof sizes }) {
  return <button {...p} className={buttonClass(variant, size, className)} />
}

export function LinkButton({ variant = 'primary', size = 'md', className, ...p }: React.ComponentProps<typeof Link> & { variant?: Variant; size?: keyof typeof sizes }) {
  return <Link {...p} className={buttonClass(variant, size, className)} />
}
