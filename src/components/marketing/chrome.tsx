import Link from 'next/link'
import { Wordmark } from '@/components/brand'
import { buttonClass, LinkButton } from '@/components/ui/button'
import { cn } from '@/lib/utils'

const NAV = [
  { href: '/explore', label: 'Explore' },
  { href: '/pricing', label: 'Pricing' },
  { href: '/docs', label: 'Docs' },
  { href: '/about', label: 'About' },
  { href: '/contact', label: 'Contact' },
]

export function SiteHeader({ current }: { current?: string }) {
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-bg/90 backdrop-blur supports-[backdrop-filter]:bg-bg/75">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <Wordmark />
        <nav aria-label="Main" className="hidden items-center gap-1 md:flex">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} aria-current={current === n.href ? 'page' : undefined} className={cn('rounded-md px-3 py-2 text-sm text-ink-2 hover:text-ink', current === n.href && 'font-medium text-ink')}>{n.label}</Link>
          ))}
        </nav>
        <div className="hidden items-center gap-2 md:flex">
          <Link href="/login" className={buttonClass('ghost')}>Log in</Link>
          <LinkButton href="/signup">Sign up</LinkButton>
        </div>
        <details className="relative md:hidden">
          <summary className={buttonClass('secondary', 'md', 'list-none cursor-pointer [&::-webkit-details-marker]:hidden')} aria-label="Open menu">Menu</summary>
          <div className="absolute right-0 mt-2 w-56 rounded-lg border border-line bg-surface p-2 shadow-[var(--shadow)]">
            {NAV.map((n) => <Link key={n.href} href={n.href} className="block rounded-md px-3 py-2 text-sm hover:bg-surface-2">{n.label}</Link>)}
            <div className="mt-2 grid grid-cols-2 gap-2 border-t border-line pt-2">
              <Link href="/login" className={buttonClass('secondary', 'sm')}>Log in</Link>
              <LinkButton href="/signup" size="sm">Sign up</LinkButton>
            </div>
          </div>
        </details>
      </div>
    </header>
  )
}

export function EndCta({ title = 'Put a gate in front of your first service.', text = 'Create a workspace, register one upstream and send a request through it. The free plan needs no card.' }: { title?: string; text?: string }) {
  return (
    <section aria-labelledby="end-cta" className="border-t border-line bg-night text-night-ink">
      <div className="mx-auto flex max-w-6xl flex-col items-start gap-6 px-4 py-16 sm:px-6 md:flex-row md:items-center md:justify-between">
        <div className="max-w-xl">
          <h2 id="end-cta" className="text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h2>
          <p className="mt-2 text-night-muted">{text}</p>
        </div>
        <div className="flex gap-3">
          <LinkButton href="/signup" variant="signal" size="lg">Sign up</LinkButton>
          <LinkButton href="/login" variant="secondary" size="lg" className="border-night-line bg-transparent text-night-ink hover:bg-night-2">Log in</LinkButton>
        </div>
      </div>
    </section>
  )
}

export function SiteFooter() {
  return (
    <footer className="border-t border-line bg-bg">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 text-sm sm:px-6 md:grid-cols-[1.4fr_1fr_1fr]">
        <div>
          <Wordmark />
          <p className="mt-3 max-w-xs text-ink-2">An API gateway that says why. Keys, scopes, limits and logs in one place.</p>
        </div>
        <nav aria-label="Product" className="space-y-2">
          <p className="font-medium">Product</p>
          {NAV.slice(0, 3).map((n) => <Link key={n.href} href={n.href} className="block text-ink-2 hover:text-ink">{n.label}</Link>)}
        </nav>
        <nav aria-label="Company" className="space-y-2">
          <p className="font-medium">Company</p>
          {NAV.slice(3).map((n) => <Link key={n.href} href={n.href} className="block text-ink-2 hover:text-ink">{n.label}</Link>)}
          <Link href="/login" className="block text-ink-2 hover:text-ink">Log in</Link>
          <Link href="/signup" className="block text-ink-2 hover:text-ink">Sign up</Link>
        </nav>
      </div>
      <p className="border-t border-line px-4 py-4 text-center text-xs text-muted sm:px-6">Billing in Portico is simulated. No money moves and no card is charged.</p>
    </footer>
  )
}
