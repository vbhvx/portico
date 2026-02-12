<!-- senior-loop -->
# Portico
An API gateway with a web console. Clients call the gateway with an API key or a short-lived access token; the gateway matches a route, checks the credential and its scopes, applies rate limits and quotas, proxies to the upstream, and records a decision for every request.

## Stack
Next.js, React, PostgreSQL (`pg`), Tailwind CSS, TypeScript, Zod, Vitest, Playwright

## Run locally
```bash
npm install
cp -n .env.example .env.local   # then fill it in
createdb portico
npm run db:migrate
npm run dev
npm run gateway   # separate terminal
npm run worker   # separate terminal
```

## Check your work
```bash
npm test
npm run typecheck
npm run lint
# focused: test:unit, test:int, test:e2e, test:api
```
Tests need `DATABASE_URL`; the suite refuses non-local databases. Use a scratch one.

## Layout
- `db/`
- `e2e/`
- `scripts/`
- `src/`: app, components, core, gateway, lib, modules
- `tests/`: integration, unit

## Rules
- Before writing code, explain your plan in plain English and wait for my OK.
- Make small changes: one slice a user can do end to end, readable in about two minutes.
- Never delete or rewrite files I did not mention.
- No new libraries, and no changes to stored data shapes, without asking.
- If the same bug survives two fixes, stop and tell me what you learned so I can restart clean.
- Money and quantities are stored as integer minor units (`price_cents`, `amount_cents`). Keep each column's type and never do this math in floating point.
- In your summary, point me to every changed line that touches money, deletes or reshapes data, controls access, or sends data outside the app.

## Done means
Tests and typecheck pass where the project has them, and I have opened the page and seen it work.
