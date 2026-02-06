import { z } from 'zod'
import { DomainError } from '@/lib/errors'
import { SCOPE_RE } from '@/core/scopes'

export const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] as const
const name = z.string().trim().min(1, 'Required').max(60, 'At most 60 characters')

export const upstreamInput = z.object({
  name,
  base_url: z.string().trim().min(1).max(500),
  connect_timeout_ms: z.number().int().min(100).max(30000).optional(),
  tls_verify: z.boolean().optional(),
  health_path: z.string().trim().startsWith('/').max(200).nullable().optional(),
}).strict()

export const routeInput = z.object({
  name,
  upstream_id: z.string().min(1),
  host: z.string().trim().toLowerCase().regex(/^[a-z0-9.-]+$/, 'Letters, numbers, dots and hyphens').max(253).nullable().optional(),
  path_pattern: z.string().trim().min(1).max(512),
  methods: z.array(z.enum(METHODS)).min(1, 'Pick at least one method'),
  strip_prefix: z.string().trim().startsWith('/').max(200).nullable().optional(),
  timeout_ms: z.number().int().min(100).max(60000).default(5000),
  required_scopes: z.array(z.string().regex(SCOPE_RE, 'Use the form resource:action, e.g. orders:read')).max(20).default([]),
  auth_mode: z.enum(['key', 'token', 'either', 'none']).default('either'),
  forward_auth: z.boolean().default(false),
  max_body_bytes: z.number().int().min(0).max(16 * 1024 * 1024).default(1048576),
  enabled: z.boolean().default(true),
}).strict()

export const clientInput = z.object({
  name,
  plan_tier: z.enum(['standard', 'premium', 'internal']).default('standard'),
  scopes: z.array(z.string().regex(SCOPE_RE, 'Use the form resource:action, e.g. orders:read')).max(50).default([]),
}).strict()

export const ratePolicyInput = z.object({
  scope: z.enum(['default', 'client', 'route', 'client_route']),
  client_id: z.string().nullable().optional(),
  route_id: z.string().nullable().optional(),
  limit: z.number().int().min(1).max(10_000_000),
  window_seconds: z.number().int().min(1).max(86400),
  burst: z.number().int().min(1).nullable().optional(),
}).strict()

export const quotaInput = z.object({
  client_id: z.string().nullable().optional(),
  route_id: z.string().nullable().optional(),
  period: z.enum(['day', 'month']),
  max_requests: z.number().int().min(1).max(1_000_000_000_000),
}).strict()

export type RouteInput = z.infer<typeof routeInput>

/** Turns a zod failure into a field-addressed DomainError (422) listing every issue. */
export function parseOrThrow<T extends z.ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  const r = schema.safeParse(data)
  if (r.success) return r.data
  const first = r.error.issues[0]!
  const field = String(first.path[0] ?? '')
  throw new DomainError('VALIDATION', first.message, { field, errors: r.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message })) })
}
