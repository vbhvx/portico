import { DomainError } from '@/lib/errors'

export type Role = 'owner' | 'admin' | 'developer' | 'viewer'
export const ROLES: Role[] = ['owner', 'admin', 'developer', 'viewer']
export type EnvKind = 'production' | 'staging'

export type Action =
  | 'config.read' | 'routes.write' | 'clients.write' | 'limits.write' | 'logs.read' | 'traffic.read' | 'audit.read'
  | 'tester.use' | 'members.manage' | 'workspace.settings' | 'billing.manage' | 'workspace.delete' | 'tokens.manage'

/** Permission matrix (SYSTEM_ARCH 9.8). `developer` can write config and use the tester only in staging. */
const MATRIX: Record<Action, { owner: boolean; admin: boolean; developer: boolean | 'staging'; viewer: boolean }> = {
  'config.read':        { owner: true, admin: true, developer: true, viewer: true },
  'routes.write':       { owner: true, admin: true, developer: 'staging', viewer: false },
  'clients.write':      { owner: true, admin: true, developer: 'staging', viewer: false },
  'limits.write':       { owner: true, admin: true, developer: false, viewer: false },
  'logs.read':          { owner: true, admin: true, developer: true, viewer: true },
  'traffic.read':       { owner: true, admin: true, developer: true, viewer: true },
  'audit.read':         { owner: true, admin: true, developer: false, viewer: true },
  'tester.use':         { owner: true, admin: true, developer: 'staging', viewer: false },
  'members.manage':     { owner: true, admin: true, developer: false, viewer: false },
  'workspace.settings': { owner: true, admin: true, developer: false, viewer: false },
  'billing.manage':     { owner: true, admin: false, developer: false, viewer: false },
  'workspace.delete':   { owner: true, admin: false, developer: false, viewer: false },
  'tokens.manage':      { owner: true, admin: true, developer: false, viewer: false },
}

export function can(role: Role, action: Action, envKind?: EnvKind): boolean {
  const v = MATRIX[action][role]
  return v === 'staging' ? envKind === 'staging' : v
}

/** Management API token scopes and the action each one grants. */
export const TOKEN_SCOPES = ['config:read', 'routes:write', 'clients:write', 'limits:write', 'logs:read', 'traffic:read', 'audit:read'] as const
export type TokenScope = (typeof TOKEN_SCOPES)[number]
const ACTION_SCOPE: Partial<Record<Action, TokenScope>> = {
  'config.read': 'config:read', 'routes.write': 'routes:write', 'clients.write': 'clients:write', 'limits.write': 'limits:write',
  'logs.read': 'logs:read', 'traffic.read': 'traffic:read', 'audit.read': 'audit:read',
}

export interface Authz { role: Role; env?: { kind: EnvKind }; tokenScopes?: string[] }

export function assertCan(ctx: Authz, action: Action) {
  if (ctx.tokenScopes) {
    const need = ACTION_SCOPE[action]
    if (!need || !ctx.tokenScopes.includes(need)) throw new DomainError('FORBIDDEN', `This token lacks the ${need ?? action} scope.`)
    if (action.endsWith('.write') && ctx.env?.kind === undefined) throw new DomainError('FORBIDDEN', 'Not allowed.')
    return
  }
  if (!can(ctx.role, action, ctx.env?.kind)) {
    const stagingOnly = MATRIX[action][ctx.role] === 'staging'
    throw new DomainError('FORBIDDEN', stagingOnly ? 'Developers can change staging only. Switch to the staging environment.' : `Your role (${ctx.role}) cannot do this.`)
  }
}
