import { EndCta } from '@/components/marketing/chrome'
import { RequestDemo } from '@/components/marketing/request-demo'
import { Mono } from '@/components/ui/misc'
import { Table, Td, Th, THead, Tr } from '@/components/ui/table'

export const metadata = { title: 'Explore', description: 'Sample gateway setups and a request demo that runs the real matcher and limiter in your browser.' }

const SETUPS = [
  {
    name: 'Orders API for a mobile app and a partner',
    text: 'One service, two kinds of caller. The mobile app can only read; the partner can also create orders and gets a much higher limit.',
    routes: [['GET', '/v1/orders/*', 'orders-api', 'orders:read'], ['POST', '/v1/orders', 'orders-api', 'orders:write'], ['GET', '/v1/health', 'orders-api', 'none (public)']],
    clients: [['mobile-app', 'orders:read', '5 per 10 s'], ['partner-api', 'orders:read, orders:write', '100 per 10 s']],
  },
  {
    name: 'Usage quotas for an import job',
    text: 'A nightly importer may call often but only a fixed number of times a day, so a runaway script cannot eat the month.',
    routes: [['GET', '/v1/catalog/*', 'catalog-api', 'catalog:read'], ['PUT', '/v1/catalog/{sku}', 'catalog-api', 'catalog:write']],
    clients: [['nightly-import', 'catalog:read, catalog:write', '20 per second, 50,000 a day'], ['storefront', 'catalog:read', '300 per second']],
  },
  {
    name: 'Staging that developers can change freely',
    text: 'Staging has its own routes, clients and keys. Developers can edit it and test with real keys; production stays with admins.',
    routes: [['ANY', '/v1/*', 'orders-staging', 'none (auth mode: key)']],
    clients: [['dev-testing', '*', '1 per second']],
  },
]

export default function Explore() {
  return (
    <>
      <section className="mx-auto max-w-6xl px-4 pb-8 pt-14 sm:px-6">
        <h1 className="max-w-3xl text-4xl font-semibold tracking-tight sm:text-5xl">See how a gateway decides, then set up your own.</h1>
        <p className="mt-4 max-w-2xl text-lg text-ink-2">Three sample setups below, and a live demo of the decision path. The demo uses the same matcher, scope check and limiter code as the gateway.</p>
      </section>
      <section aria-labelledby="demo" className="mx-auto max-w-6xl px-4 pb-16 sm:px-6">
        <h2 id="demo" className="mb-4 text-2xl font-semibold tracking-tight">Send a request</h2>
        <RequestDemo />
      </section>
      <section aria-labelledby="setups" className="border-t border-line bg-surface">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
          <h2 id="setups" className="text-2xl font-semibold tracking-tight">Sample setups</h2>
          <p className="mt-2 text-sm text-muted">Illustrative configurations, not customer data.</p>
          <div className="mt-8 space-y-12">
            {SETUPS.map((s) => (
              <article key={s.name} aria-label={s.name}>
                <h3 className="text-lg font-medium">{s.name}</h3>
                <p className="mt-1 max-w-2xl text-ink-2">{s.text}</p>
                <div className="mt-4 grid gap-4 lg:grid-cols-2">
                  <Table><THead><Th>Method</Th><Th>Path</Th><Th>Upstream</Th><Th>Needs</Th></THead>
                    <tbody>{s.routes.map((r) => <Tr key={`${r[0]}${r[1]}`}><Td label="Method"><Mono>{r[0]}</Mono></Td><Td label="Path"><Mono>{r[1]}</Mono></Td><Td label="Upstream">{r[2]}</Td><Td label="Needs">{r[3]}</Td></Tr>)}</tbody></Table>
                  <Table><THead><Th>Client</Th><Th>Scopes</Th><Th>Limit</Th></THead>
                    <tbody>{s.clients.map((c) => <Tr key={c[0]!}><Td label="Client">{c[0]}</Td><Td label="Scopes"><Mono>{c[1]}</Mono></Td><Td label="Limit">{c[2]}</Td></Tr>)}</tbody></Table>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>
      <EndCta />
    </>
  )
}
