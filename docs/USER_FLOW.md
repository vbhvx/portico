# User flow as implemented

Follows `PROMPT.txt`. Where it differs, the difference is stated here. "Gap" means not built.

## 1-2. Entry and public pages
`/` landing (hero with a labelled sample log, request path, refusals, keys, limits, propagation, audit, start steps, plans, CTA), `/explore` (three sample setups and a client-side demo that runs the real router, scope check and token bucket), `/pricing` (Free 3 routes / 5 clients / 100k requests / 7-day logs, Team, Scale; buttons go to `/signup?plan=...`), `/about`, `/contact` (a `mailto:` link, nothing stored), `/docs` (quick start, routes and upstreams, keys and tokens, rate limits and quotas, error contract, management API reference). Every public page ends with a Sign up / Log in call to action.

## 3. Account access
- Sign up: name, work email, password (8+). A banner shows a plan chosen on pricing; the plan is applied when the first workspace is created (simulated invoice and test card). Then `/verify-email` asks to confirm; you can continue to setup without confirming.
- Log in: email and password, forgot password, sign up, Google and GitHub buttons (disabled with a note when not configured). A deactivated account gets a "Reactivate and log in" button after a correct password. After login: the page first requested (`?next=`, validated), else the last workspace dashboard, else onboarding.

## 4. Authentication
- Email verification at `/verify-email?token=`; needed to create clients and keys (enforced in the service layer); resend banner in the shell.
- Two-factor after a correct password: authenticator code (own RFC 6238 TOTP via `otpauth`, replay-guarded), emailed 6-digit code, or recovery code. Turned on in Security (QR code, 10 single-use recovery codes). Emailed code: 10 minutes, 5 attempts.
- OAuth: implemented, verified-email-only linking, marks users verified. **Not exercised against real providers.**
- Password recovery: emailed single-use link (1 hour); success signs out every session.
- Step-up: changing email, deleting a workspace, transferring ownership and revoking all keys require a sign-in or password check within 10 minutes; destructive actions always ask for the password.

## 5. Onboarding (forced, four steps)
Profile, preferences (theme, email notification choices, traffic type), initial configuration (workspace name and address, first environment, first upstream with a prefilled demo URL), launch checklist. Console pages redirect to onboarding until step 3 is done. **Interpretation:** the checklist step needs the console (create route, client, key, test, read the log), so console pages are reachable while you are on the checklist step; "Finish onboarding" can be pressed at any time and the checklist stays on the dashboard until complete. Deviation: the checklist links into the console rather than embedding the forms.

## 6-7. Console
Left rail, top bar with workspace and environment switcher, Cmd+K palette (pages, routes and clients), config version badge with live propagation indicator (polls gateway heartbeats). Dashboard: requests per second, error rate, p50/p95/p99, blocked, top consumers, blocked reasons, checklist, recent audit entries. Sections: Routes (create and edit with ETag conflict detection, enable/disable, delete), Upstreams (health check), Clients (scopes, tier, issue, rotate with overlap, revoke, suspend, token exchange), Limits and quotas (client, route, client-and-route, default, quotas; live counters; effective-limit explainer), Logs (filters in the URL, live tail over SSE, detail page with reason and fix link), Test request, Traffic, Governance (reasons, policies, role matrix), Audit log, Environments, Members (roles, invitations, transfer ownership), Notifications (mark all read), Messages (new, reply, close, reopen), Profile (info, connected accounts, activity).
Deviations: charts are inline SVG with a table alternative (no Recharts/TanStack Query); live counters on the Limits page are derived from the request log (about a minute behind) rather than read from the gateway.

## 8. Account and support
Account settings (name, language, time zone, theme, notifications, workspaces), Billing (cards, invoices) and Subscription (upgrade now, downgrade or cancel at period end, resume) are simulated. Security: 2FA, change password, change email, sessions list and revoke, management API tokens. Help and support: searchable articles and a request form that opens a Messages thread.

## 9. Lifecycle
Logout clears the session. Deactivation (password) signs out everywhere and takes owned workspaces offline (their keys stop working); data kept 30 days; login offers reactivation; a worker job purges after 30 days. Deletion (password and emailed code) removes the account and every workspace the person solely owns, with clients, keys and logs, and publishes a tombstone so gateways unload them; it is blocked while a shared workspace is still owned. Deviation: PROMPT says "queues a purge"; here the purge runs in the same transaction.

## Rules that tie it together
All implemented and covered by tests or the Playwright flow: protected pages redirect to login and return; unfinished onboarding redirects; signed-in users are bounced from login/signup; `/app` goes to the last workspace; unknown or foreign workspace is a 404; roles per workspace (developer: staging only); a key belongs to one client and a client to one environment; plaintext shown once; revoked keys rejected on the next config version (at most 5 s); effective limit is the lowest of plan, default, client, route and client-route limits; throttled calls return 429 with Retry-After; every configuration change writes an audit row in the same transaction; clients and keys need a verified email; destructive actions need the password; billing is simulated.

## Known gaps against SYSTEM_ARCH.md
Go data plane and Redis (replaced by a TypeScript gateway and in-memory counters), Drizzle (plain SQL), partitioned events and rollup tables (plain table, aggregates computed on read), config rollback button, outbound webhooks, Resend/Stripe/R2/Sentry/OTel integrations, per-route CORS, HTTP retries, upstream-credential injection, hash-chained audit, SAML/SCIM. See `../BUILD_REPORT.md`.
