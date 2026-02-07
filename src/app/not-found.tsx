import Link from 'next/link'
import { Wordmark } from '@/components/brand'
import { buttonClass } from '@/components/ui/button'

export const metadata = { title: 'Not found' }

export default function NotFound() {
  return (
    <main id="main" className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center px-6 py-16">
      <Wordmark />
      <p className="mono mt-10 text-sm text-muted">404</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight">There is nothing at this address.</h1>
      <p className="mt-3 text-ink-2">The page does not exist, or it belongs to a workspace you are not a member of. We show the same page for both on purpose.</p>
      <div className="mt-8 flex gap-3">
        <Link href="/app" className={buttonClass('primary')}>Go to your console</Link>
        <Link href="/" className={buttonClass('secondary')}>Back to the home page</Link>
      </div>
    </main>
  )
}
