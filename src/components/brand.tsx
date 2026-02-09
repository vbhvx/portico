import Link from 'next/link'
import { cn } from '@/lib/utils'

export function Mark({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M2 8.5 12 3l10 5.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M5.5 11v8M10 11v8M14 11v8M18.5 11v8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="M3 21h18" stroke="var(--signal)" strokeWidth="2" strokeLinecap="round" />
    </svg>
  )
}

export function Wordmark({ href = '/', className }: { href?: string; className?: string }) {
  return (
    <Link href={href} className={cn('inline-flex items-center gap-2 text-lg font-semibold tracking-tight text-ink', className)} aria-label="Portico home">
      <Mark /> Portico
    </Link>
  )
}
