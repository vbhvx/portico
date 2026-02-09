'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Wordmark } from '@/components/brand'
import { cn } from '@/lib/utils'
import { envNav, ICONS, personalNav, type NavItem } from './nav'
import { CommandPalette } from './command-palette'
import type { Role } from '@/modules/workspaces/rbac'

export interface ShellWorkspace { slug: string; name: string; role: Role }

function Icon({ name, className }: { name: string; className?: string }) {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}><path d={ICONS[name] ?? ICONS.more} /></svg>
}

function parse(pathname: string) {
  const m = /^\/app\/w\/([^/]+)(?:\/e\/(production|staging))?/.exec(pathname)
  return { ws: m?.[1] ?? null, env: m?.[2] ?? null }
}

function group(items: NavItem[]) {
  const out: { section: string; items: NavItem[] }[] = []
  for (const i of items) { const g = out.find((x) => x.section === i.section); if (g) g.items.push(i); else out.push({ section: i.section, items: [i] }) }
  return out
}

export function Shell({ user, workspaces, unread, logout, children }: { user: { name: string; email: string; verified: boolean }; workspaces: ShellWorkspace[]; unread: number; logout: () => Promise<void>; children: React.ReactNode }) {
  const pathname = usePathname()
  const { ws, env } = parse(pathname)
  const current = workspaces.find((w) => w.slug === ws)
  const nav = useMemo(() => (current ? [...envNav(current.slug, env ?? 'production', current.role), ...personalNav] : personalNav), [current, env])
  const [palette, setPalette] = useState(false)
  const menu = useRef<HTMLDetailsElement>(null)

  useEffect(() => {
    const on = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette((v) => !v) } }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [])
  useEffect(() => { menu.current?.removeAttribute('open') }, [pathname])

  const active = (href: string) => pathname === href || pathname.startsWith(href + '/')
  const swapEnv = (to: string) => (env ? pathname.replace(`/e/${env}`, `/e/${to}`) : `/app/w/${ws}/e/${to}/dashboard`)
  const primary = current ? nav.slice(0, 7).filter((n) => ['Dashboard', 'Routes', 'Clients', 'Logs'].includes(n.label)) : []

  return (
    <div className="min-h-dvh md:grid md:grid-cols-[15rem_1fr]">
      <aside className="night sticky top-0 hidden h-dvh flex-col overflow-y-auto border-r border-night-line bg-night text-night-ink md:flex" aria-label="Console">
        <div className="px-4 py-4"><Wordmark href="/app" className="text-night-ink" /></div>
        <nav className="flex-1 px-2 pb-4" aria-label="Primary">
          {group(nav).map((g) => (
            <div key={g.section + g.items[0]!.href} className="mt-3 first:mt-0">
              {g.section && <p className="px-3 pb-1 pt-2 text-xs text-night-muted">{g.section}</p>}
              <ul>{g.items.map((i) => (
                <li key={i.href}>
                  <Link href={i.href} aria-current={active(i.href) ? 'page' : undefined} className={cn('flex items-center gap-3 rounded-md px-3 py-2 text-sm text-night-muted hover:bg-night-2 hover:text-night-ink', active(i.href) && 'bg-night-2 text-night-ink')}>
                    <Icon name={i.icon} className={active(i.href) ? 'text-signal' : ''} />
                    <span className="flex-1">{i.label}</span>
                    {i.label === 'Notifications' && unread > 0 && <span className="rounded-full bg-signal px-1.5 text-xs font-semibold text-signal-ink">{unread}</span>}
                  </Link>
                </li>
              ))}</ul>
            </div>
          ))}
        </nav>
      </aside>

      <div className="flex min-w-0 flex-col pb-16 md:pb-0">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-line bg-bg/90 px-3 backdrop-blur sm:px-5">
          <div className="hidden sm:block md:hidden"><Wordmark href="/app" className="text-base" /></div>
          {current && (
            <details className="relative" ref={undefined}>
              <summary className="flex h-9 cursor-pointer list-none items-center gap-2 rounded-md border border-line bg-surface px-3 text-sm [&::-webkit-details-marker]:hidden" aria-label="Switch workspace">
                <span className="max-w-[6.5rem] truncate font-medium sm:max-w-[9rem]">{current.name}</span>
                <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M4 6l4 4 4-4" /></svg>
              </summary>
              <div className="absolute left-0 mt-2 w-64 rounded-lg border border-line bg-surface p-1 shadow-[var(--shadow)]">
                {workspaces.map((w) => <Link key={w.slug} href={`/app/w/${w.slug}/e/production/dashboard`} className={cn('block rounded-md px-3 py-2 text-sm hover:bg-surface-2', w.slug === ws && 'font-medium')}>{w.name}<span className="block text-xs text-muted">{w.role}</span></Link>)}
                <Link href="/app/new" className="mt-1 block border-t border-line px-3 py-2 text-sm text-ink-2 hover:bg-surface-2">New workspace</Link>
              </div>
            </details>
          )}
          {current && env && (
            <div role="group" aria-label="Environment" className="flex rounded-md border border-line bg-surface p-0.5 text-sm">
              {['production', 'staging'].map((e) => <Link key={e} href={swapEnv(e)} aria-current={env === e ? 'true' : undefined} className={cn('rounded px-2.5 py-1', env === e ? 'bg-ink text-bg' : 'text-ink-2 hover:text-ink')}>{e === 'production' ? 'Production' : 'Staging'}</Link>)}
            </div>
          )}
          <div className="ml-auto flex items-center gap-2">
            <button type="button" onClick={() => setPalette(true)} className="hidden h-9 items-center gap-3 rounded-md border border-line bg-surface px-3 text-sm text-ink-2 hover:text-ink sm:flex" aria-label="Open command palette">
              Jump to <kbd className="mono rounded border border-line px-1.5 text-xs">Cmd K</kbd>
            </button>
            <Link href="/app/notifications" className="relative flex h-9 w-9 items-center justify-center rounded-md text-ink-2 hover:bg-surface-2 hover:text-ink" aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}>
              <Icon name="bell" />{unread > 0 && <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-signal" aria-hidden="true" />}
            </Link>
            <details className="relative" ref={menu}>
              <summary className="flex h-9 cursor-pointer list-none items-center rounded-md px-2 text-sm hover:bg-surface-2 [&::-webkit-details-marker]:hidden" aria-label="Account menu">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-night text-xs font-semibold text-night-ink">{user.name.slice(0, 1).toUpperCase()}</span>
              </summary>
              <div className="absolute right-0 mt-2 w-60 rounded-lg border border-line bg-surface p-1 shadow-[var(--shadow)]">
                <div className="border-b border-line px-3 py-2"><p className="truncate text-sm font-medium">{user.name}</p><p className="truncate text-xs text-muted">{user.email}</p></div>
                <Link href="/app/profile" className="block rounded-md px-3 py-2 text-sm hover:bg-surface-2">Profile</Link>
                <Link href="/app/account/security" className="block rounded-md px-3 py-2 text-sm hover:bg-surface-2">Security</Link>
                <Link href="/app/account/billing" className="block rounded-md px-3 py-2 text-sm hover:bg-surface-2">Billing</Link>
                <form action={logout}><button type="submit" className="block w-full rounded-md px-3 py-2 text-left text-sm hover:bg-surface-2">Log out</button></form>
              </div>
            </details>
          </div>
        </header>
        <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-3 py-6 sm:px-6">{children}</main>
      </div>

      <nav aria-label="Quick links" className="night fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-night-line bg-night text-night-muted md:hidden">
        {(primary.length ? primary : personalNav.slice(0, 4)).map((n) => (
          <Link key={n.href} href={n.href} aria-current={active(n.href) ? 'page' : undefined} className={cn('flex flex-col items-center gap-0.5 py-2 text-[11px]', active(n.href) && 'text-night-ink')}>
            <Icon name={n.icon} className={active(n.href) ? 'text-signal' : ''} />{n.label}
          </Link>
        ))}
        <details className="group relative">
          <summary className="flex cursor-pointer list-none flex-col items-center gap-0.5 py-2 text-[11px] [&::-webkit-details-marker]:hidden"><Icon name="more" />More</summary>
          <div className="night absolute bottom-full right-0 mb-2 max-h-[70dvh] w-64 overflow-y-auto rounded-lg border border-night-line bg-night-2 p-1 shadow-[var(--shadow)]">
            {nav.map((i) => <Link key={i.href} href={i.href} className="flex items-center gap-3 rounded-md px-3 py-2 text-sm text-night-ink hover:bg-night"><Icon name={i.icon} />{i.label}</Link>)}
          </div>
        </details>
      </nav>

      <CommandPalette open={palette} onClose={() => setPalette(false)} ws={ws} env={env} pages={nav.map((n) => ({ label: n.label, href: n.href }))} />
    </div>
  )
}
