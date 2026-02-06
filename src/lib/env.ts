import { z } from 'zod'

const optional = z.string().optional().transform((v) => (v && v.length > 0 ? v : undefined))
const bool = z.string().optional().transform((v) => v === 'true' || v === '1')

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_URL: z.string().url().default('http://localhost:3000'),
  DATABASE_URL: z.string().min(1),
  SESSION_PEPPER: z.string().min(32, 'SESSION_PEPPER must be at least 32 characters'),
  ENCRYPTION_KEY: z.string().min(32, 'ENCRYPTION_KEY must be at least 32 characters'),
  KEY_PEPPER: z.string().min(32, 'KEY_PEPPER must be at least 32 characters'),
  GATEWAY_NODE_SECRET: z.string().min(32, 'GATEWAY_NODE_SECRET must be at least 32 characters'),
  SNAPSHOT_SIGNING_SECRET: z.string().min(32, 'SNAPSHOT_SIGNING_SECRET must be at least 32 characters'),
  GATEWAY_URL: z.string().url().default('http://localhost:8080'),
  ALLOW_PRIVATE_UPSTREAMS: bool,
  GOOGLE_CLIENT_ID: optional,
  GOOGLE_CLIENT_SECRET: optional,
  GITHUB_CLIENT_ID: optional,
  GITHUB_CLIENT_SECRET: optional,
  CRON_SECRET: optional,
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
})

export type Env = z.infer<typeof schema>

let cached: Env | undefined

/** Validated at first use so a bad deploy fails loudly with the names of the missing keys. */
export function env(): Env {
  if (cached) return cached
  const parsed = schema.safeParse(process.env)
  if (!parsed.success) {
    const keys = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')
    throw new Error(`Invalid environment: ${keys}`)
  }
  cached = parsed.data
  return cached
}

export const isProd = () => env().NODE_ENV === 'production'
