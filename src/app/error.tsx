'use client'
import { Button } from '@/components/ui/button'

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main id="main" className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center px-6 py-16">
      <h1 className="text-2xl font-semibold tracking-tight">Something broke on our side.</h1>
      <p className="mt-3 text-ink-2">Nothing you did caused this. Try again; if it keeps happening, quote this reference when you contact support.</p>
      {error.digest && <p className="mono mt-3 text-sm text-muted">Reference {error.digest}</p>}
      <div className="mt-6"><Button onClick={reset}>Try again</Button></div>
    </main>
  )
}
