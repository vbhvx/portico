# Portico

An API gateway with a web console. Clients call the gateway with an API key or a short-lived access token; the gateway matches a route, checks the credential and its scopes, applies rate limits and quotas, proxies to the upstream, and records a decision for every request. The console (Next.js) is the control plane: upstreams, routes, clients and keys, limits, logs, traffic, audit, members, billing (simulated) and the account lifecycle.

Design documents: `../PROMPT.txt` (product flow) and `../SYSTEM_ARCH.md` (architecture). What this build does and does not implement is in `../BUILD_REPORT.md` and `docs/USER_FLOW.md`.

## Stack

| Part | Choice |
|---|---|
| Console and management API | Next.js 15 (App Router, server actions), React 19, Tailwind 4, TypeScript |
| Data plane (`src/gateway`, `scripts/gateway.ts`) | TypeScript on Node, `undici` for upstream connections, in-memory signed snapshot |
| Database | PostgreSQL 16 via `pg` and plain SQL migrations (`db/migrations`) |
| Validation | zod |
| Crypto | Argon2id (`@node-rs/argon2`), HMAC-SHA256 key hashes, Ed25519 (EdDSA) access tokens, RFC 6238 TOTP (`otpauth`), AES-256-GCM |
| Tests | Vitest (unit and integration against a real Postgres), Playwright (one end-to-end flow) |

## Run it

Needs Node 22+ and a local PostgreSQL.

```sh
npm install
createdb portico
cp .env.example .env.local        # edit DATABASE_URL; values are placeholders, generate your own secrets
set -a; . ./.env.local; set +a
npm run db:migrate
npm run build && npm start        # console on :3000   (or: npm run dev)
npm run gateway                   # data plane on :8080, admin/metrics on 127.0.0.1:8081
npm run worker                    # background jobs, once a minute (optional)
```

Then open http://localhost:3000, sign up, and follow the launch checklist. Mail never leaves the machine: find links and codes at `/dev/mail`. The onboarding form prefills a bundled demo upstream (`/api/demo-upstream`) so the first route works with nothing else running. In local development the gateway addresses an environment by path: `http://localhost:8080/w/<workspace>/<production|staging>/<route path>`.

## Scripts

| Command | What it does |
|---|---|
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint (flat config) |
| `npm test` | all Vitest tests (needs `DATABASE_URL`; the suite refuses non-local databases) |
| `npm run test:unit` / `test:int` | unit tests only / integration tests only |
| `npm run test:e2e` | Playwright flow; needs the console and gateway running and `WEB_URL` set |
| `npm run build` | production build |
| `npm run db:migrate` | apply SQL migrations |
| `npm run worker -- --once` | run every scheduled job once |
| `npm run echo` | standalone echo upstream on :9090 |

## Environment variables

See `.env.example`. Required: `DATABASE_URL`, `SESSION_PEPPER`, `ENCRYPTION_KEY`, `KEY_PEPPER`, `GATEWAY_NODE_SECRET`, `SNAPSHOT_SIGNING_SECRET` (each secret at least 32 characters). `ALLOW_PRIVATE_UPSTREAMS=true` is for local development only; without it upstreams on loopback, private, link-local and metadata ranges are refused. OAuth buttons work only when both values of a provider are set. `CRON_SECRET` enables `POST /api/internal/jobs`.

## Layout

```
src/core        pure, shared by gateway, console and the Explore demo: path grammar, router, limits math, scopes, error contract, snapshot types
src/gateway     the data plane: state, authn, rules, counters, proxy, SSRF guard, breaker, events, sync, HTTP server
src/modules     console services: identity, workspaces, config (upstreams, routes, clients, policies, snapshot), analytics, billing, tokens, inbox, notifications, jobs, tester
src/lib         db, crypto, keys and JWT, ids, env, rate limiter, management API (api/v1.ts), docs content
src/app         pages and server actions; route groups (marketing) and (auth)
db/migrations   forward-only SQL
tests, e2e      Vitest and Playwright
```

The gateway never touches the database. It pulls signed config snapshots from `/api/internal/snapshot` (long poll, node credential), pushes request events to `/api/internal/ingest` (batched NDJSON, at-least-once, deduplicated by id), and reports applied versions via `/api/internal/heartbeat`; the console shows those as the propagation indicator.

## Simulation boundaries (binding)

- Billing is simulated. Plans, subscriptions, cards and invoices are rows flagged `simulated`; no payment provider is called; only brand, last four digits and expiry of a Luhn-valid test number are stored.
- Email is a development outbox table shown at `/dev/mail`. No provider is wired.
- Google and GitHub sign-in are implemented (Authorization Code with PKCE) but only active when credentials are configured; they were not exercised against the real providers.
- Support replies are an automatic acknowledgement; no one reads the inbox.
- Redis is not used: rate-limit and quota counters live in the gateway process (single instance accurate; several instances would each count separately). See `docs/USER_FLOW.md` for the full list of deviations.
