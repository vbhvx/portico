import 'server-only'
import { isDomainError } from '@/lib/errors'
import type { ActionState } from './action-types'

export type { ActionState }

const isNextControl = (e: unknown) => {
  const d = (e as { digest?: unknown } | null)?.digest
  return typeof d === 'string' && (d.startsWith('NEXT_REDIRECT') || d.startsWith('NEXT_HTTP_ERROR_FALLBACK') || d === 'NEXT_NOT_FOUND')
}

/** Wrap an action body: domain errors become field/form errors, Next control-flow errors pass through, the rest are masked. */
export async function run(fn: () => Promise<ActionState | void>): Promise<ActionState> {
  try {
    return (await fn()) ?? { ok: true }
  } catch (e) {
    if (isNextControl(e)) throw e
    if (isDomainError(e)) return { ok: false, error: e.message, field: typeof e.extra.field === 'string' ? e.extra.field : undefined, code: e.code, data: e.extra }
    console.error('[action] unexpected error', e)
    return { ok: false, error: 'Something went wrong on our side. Try again in a moment.' }
  }
}

export const str = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim()
export const raw = (fd: FormData, k: string) => String(fd.get(k) ?? '')
export const strs = (fd: FormData, k: string) => fd.getAll(k).map(String)
export const bool = (fd: FormData, k: string) => fd.get(k) === 'on' || fd.get(k) === 'true'
export const num = (fd: FormData, k: string) => { const v = String(fd.get(k) ?? '').trim(); return v === '' ? undefined : Number(v) }
/** Comma, space or newline separated list. */
export const list = (fd: FormData, k: string) => str(fd, k).split(/[\s,]+/).filter(Boolean)
