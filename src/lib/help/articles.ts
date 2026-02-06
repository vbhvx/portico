export interface Article { slug: string; title: string; body: string; tags: string[] }

export const ARTICLES: Article[] = [
  { slug: 'first-request', title: 'Send your first request through the gateway', tags: ['start', 'test', 'tester'], body: 'Register an upstream, create a route, create a client with the scope the route needs, issue a key and copy it. Open Test request, paste the key and send. The request appears in Logs within seconds.' },
  { slug: 'scope-missing', title: 'Why did I get 403 scope_missing?', tags: ['403', 'scope', 'permissions'], body: 'The route lists required scopes and the client does not hold all of them. Open the log record: it shows what the route required and what the client had. Add the scope on the client page.' },
  { slug: 'rate-limited', title: 'Why did I get 429 rate_limited?', tags: ['429', 'limit', 'throttle', 'retry-after'], body: 'A rate limit was reached. Every applicable limit is checked and the lowest decides. The response carries Retry-After in seconds. The log record names which rule refused it. Raise or remove it on Limits and quotas.' },
  { slug: 'quota', title: 'Quotas and the monthly request allowance', tags: ['quota', 'plan', 'monthly'], body: 'Quotas count requests per UTC day or month. The plan also has a workspace-wide monthly allowance. Past it, requests get 429 quota_exceeded until the next month or an upgrade.' },
  { slug: 'rotate-key', title: 'Rotate a key without downtime', tags: ['key', 'rotate', 'overlap', 'revoke'], body: 'Rotate creates a new key and keeps the old one working for the overlap you choose. Deploy the new key to your caller, then let the old one expire, or revoke it early.' },
  { slug: 'lost-key', title: 'I lost a key', tags: ['key', 'lost', 'reveal'], body: 'Keys are shown once and stored only as a hash, so they cannot be recovered. Issue a new key for the client and revoke the old one.' },
  { slug: 'two-factor', title: 'Turn on two-factor sign-in', tags: ['2fa', 'otp', 'totp', 'recovery'], body: 'Security, Two-factor sign-in. Set up an authenticator app and save the ten recovery codes; each works once. You can also turn on emailed codes.' },
  { slug: 'roles', title: 'What each role can do', tags: ['roles', 'members', 'permissions'], body: 'Owners manage billing and deletion. Admins manage routes, clients, limits and members. Developers read logs and change staging only. Viewers are read-only.' },
  { slug: 'propagation', title: 'When does a change take effect?', tags: ['propagation', 'config', 'version'], body: 'Gateways pull a new config version within a few seconds. The badge at the top of every environment page turns green when every running gateway has applied the latest version.' },
  { slug: 'delete-account', title: 'Deactivate or delete my account', tags: ['delete', 'deactivate', 'account'], body: 'Deactivation signs you out everywhere and takes your workspaces offline for 30 days; logging in offers to reactivate. Deletion needs your password and an emailed code, and permanently removes your account and the workspaces you solely own.' },
  { slug: 'billing', title: 'About billing here', tags: ['billing', 'invoice', 'card', 'simulated'], body: 'Billing is simulated. Plans, cards and invoices are records only and no payment is made. Only the last four digits of a test card are kept.' },
]

export function searchArticles(q: string): Article[] {
  const t = q.trim().toLowerCase()
  if (!t) return ARTICLES
  const words = t.split(/\s+/)
  return ARTICLES.map((a) => ({ a, score: words.reduce((s, w) => s + (a.title.toLowerCase().includes(w) ? 3 : 0) + (a.tags.some((x) => x.includes(w)) ? 2 : 0) + (a.body.toLowerCase().includes(w) ? 1 : 0), 0) })).filter((x) => x.score > 0).sort((a, b) => b.score - a.score).map((x) => x.a)
}
