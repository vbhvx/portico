import { can, type Role } from '@/modules/workspaces/rbac'

export interface NavItem { href: string; label: string; icon: string; section: string }

/** Icon paths are 24x24 strokes. One style, one weight. */
export const ICONS: Record<string, string> = {
  dashboard: 'M4 13h6V4H4v9zm0 7h6v-5H4v5zm10 0h6V11h-6v9zm0-16v5h6V4h-6z',
  routes: 'M5 5h5v5H5zM14 14h5v5h-5zM10 7.5h4a3 3 0 0 1 3 3V14',
  upstreams: 'M4 6h16M4 12h16M4 18h16M8 6v0M8 12v0M8 18v0',
  clients: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 20a8 8 0 0 1 16 0',
  limits: 'M4 17l5-5 4 4 7-8M4 20h16',
  logs: 'M5 5h14M5 10h14M5 15h9M5 20h6',
  test: 'M7 4l12 8-12 8z',
  traffic: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  governance: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
  environments: 'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5',
  members: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2 20a7 7 0 0 1 14 0M17 11a3 3 0 1 0 0-6M22 20a6 6 0 0 0-4-5.6',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12l2-1-1-3-2 .5-1.5-1.5L17 4l-3-1-1 2h-2L10 3 7 4l.5 2.5L6 8l-2-.5-1 3 2 1v1l-2 1 1 3 2-.5L7.5 18 7 20l3 1 1-2h2l1 2 3-1-.5-2.5L18 16l2 .5 1-3-2-1z',
  audit: 'M7 3h8l4 4v14H7zM14 3v5h5M10 13h6M10 17h6',
  bell: 'M6 9a6 6 0 1 1 12 0c0 6 2 7 2 7H4s2-1 2-7zM10 20a2 2 0 0 0 4 0',
  inbox: 'M4 13l2-8h12l2 8M4 13v6h16v-6M4 13h5l1 2h4l1-2h5',
  profile: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM5 21a7 7 0 0 1 14 0',
  security: 'M6 11V8a6 6 0 1 1 12 0v3M5 11h14v10H5zM12 15v2',
  billing: 'M3 7h18v12H3zM3 11h18M7 15h4',
  support: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 1-1 1.7M12 17v.5',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
}

export function envNav(ws: string, env: string, role: Role): NavItem[] {
  const b = `/app/w/${ws}/e/${env}`
  const items: NavItem[] = [
    { href: `${b}/dashboard`, label: 'Dashboard', icon: 'dashboard', section: '' },
    { href: `${b}/routes`, label: 'Routes', icon: 'routes', section: 'Gateway' },
    { href: `${b}/upstreams`, label: 'Upstreams', icon: 'upstreams', section: 'Gateway' },
    { href: `${b}/clients`, label: 'Clients', icon: 'clients', section: 'Gateway' },
    { href: `${b}/limits`, label: 'Limits and quotas', icon: 'limits', section: 'Gateway' },
    { href: `${b}/logs`, label: 'Logs', icon: 'logs', section: 'Gateway' },
    { href: `${b}/test`, label: 'Test request', icon: 'test', section: 'Gateway' },
    { href: `${b}/traffic`, label: 'Traffic', icon: 'traffic', section: 'Insight' },
    { href: `${b}/governance`, label: 'Governance', icon: 'governance', section: 'Insight' },
  ]
  if (can(role, 'audit.read')) items.push({ href: `/app/w/${ws}/audit`, label: 'Audit log', icon: 'audit', section: 'Insight' })
  items.push({ href: `/app/w/${ws}/environments`, label: 'Environments', icon: 'environments', section: 'Workspace' })
  items.push({ href: `/app/w/${ws}/members`, label: 'Members', icon: 'members', section: 'Workspace' })
  if (can(role, 'workspace.settings')) items.push({ href: `/app/w/${ws}/settings`, label: 'Workspace settings', icon: 'settings', section: 'Workspace' })
  return items
}

export const personalNav: NavItem[] = [
  { href: '/app/notifications', label: 'Notifications', icon: 'bell', section: 'You' },
  { href: '/app/inbox', label: 'Messages', icon: 'inbox', section: 'You' },
  { href: '/app/profile', label: 'Profile', icon: 'profile', section: 'You' },
  { href: '/app/account/security', label: 'Security', icon: 'security', section: 'Account' },
  { href: '/app/account/billing', label: 'Billing', icon: 'billing', section: 'Account' },
  { href: '/app/account/subscription', label: 'Subscription', icon: 'limits', section: 'Account' },
  { href: '/app/account/settings', label: 'Account settings', icon: 'settings', section: 'Account' },
  { href: '/app/account/support', label: 'Help and support', icon: 'support', section: 'Account' },
]
