import { Wordmark } from '@/components/brand'

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,28rem)]">
      <aside className="night hidden bg-night p-10 text-night-ink lg:flex lg:flex-col lg:justify-between">
        <Wordmark className="text-night-ink" />
        <div className="max-w-md">
          <p className="text-2xl font-semibold tracking-tight">Keys in. Authenticated, rate-limited traffic out.</p>
          <p className="mt-3 text-night-muted">The console is where you register upstreams, map routes, issue keys and read why a request was refused.</p>
        </div>
        <p className="text-xs text-night-muted">Billing here is simulated. Mail goes to a development outbox.</p>
      </aside>
      <main id="main" className="mx-auto flex w-full max-w-md flex-col justify-center px-6 py-12">
        <div className="mb-8 lg:hidden"><Wordmark /></div>
        {children}
      </main>
    </div>
  )
}
