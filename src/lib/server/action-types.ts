/** What every server action returns to <ActionForm>. Redirects are thrown by Next and re-thrown by `run`. */
export type ActionState = {
  ok: boolean
  message?: string
  error?: string
  /** Field the error belongs to (matches the input's `name`). */
  field?: string
  code?: string
  data?: Record<string, unknown>
} | null
