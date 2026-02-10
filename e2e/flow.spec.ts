import { expect, test } from '@playwright/test'

const stamp = Date.now().toString(36)
const email = `e2e-${stamp}@example.test`
const password = 'correct horse battery'
const slug = `e2e-${stamp}`

test('sign up, onboard, route traffic through the gateway and read the log', async ({ page, context }) => {
  // Public pages exist and every one ends with a call to action.
  for (const p of ['/', '/explore', '/pricing', '/about', '/contact', '/docs', '/docs/errors']) {
    const r = await page.goto(p)
    expect(r?.status(), p).toBe(200)
    await expect(page.getByRole('link', { name: 'Sign up' }).first()).toBeVisible()
  }
  // Protected pages send a logged-out visitor to login, remembering the target.
  await page.goto('/app/w/nope/e/production/routes')
  await expect(page).toHaveURL(/\/login\?next=%2Fapp%2Fw%2Fnope/)

  await page.goto('/signup?plan=team')
  await expect(page.getByText('Team plan chosen')).toBeVisible()
  await page.getByLabel('Name').fill('E2E Tester')
  await page.getByLabel('Work email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByRole('heading', { name: 'Check your inbox' })).toBeVisible()

  // Verify through the development outbox link.
  await page.goto(`/dev/mail?to=${encodeURIComponent(email)}`)
  const href = await page.locator('a', { hasText: '/verify-email?token=' }).first().getAttribute('href')
  await page.goto(href!)
  await expect(page.getByRole('heading', { name: 'Email verified' })).toBeVisible()

  // Unfinished onboarding redirects app pages.
  await page.goto('/app')
  await expect(page).toHaveURL(/\/onboarding\/profile/)
  await page.getByLabel('Company').fill('Acme')
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page).toHaveURL(/\/onboarding\/preferences/)
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page).toHaveURL(/\/onboarding\/workspace/)
  await page.getByLabel('Workspace name').fill(`E2E ${stamp}`)
  await page.getByLabel('Workspace address').fill(slug)
  await page.getByRole('button', { name: 'Create workspace' }).click()
  await expect(page).toHaveURL(/\/onboarding\/checklist/)
  await expect(page.getByText('Register an upstream')).toBeVisible()

  const base = `/app/w/${slug}/e/production`
  // Route to the bundled demo upstream.
  await page.goto(`${base}/routes`)
  await page.getByLabel('Name', { exact: true }).fill('echo')
  await page.getByLabel('Path pattern').fill('/echo/*')
  await page.getByLabel('Required scopes').fill('echo:read')
  await page.getByRole('button', { name: 'Create route' }).click()
  await expect(page).toHaveURL(/\/routes\/rt_/)

  // Client with a first key; the plaintext is shown once.
  await page.goto(`${base}/clients`)
  await page.getByLabel('Name', { exact: true }).fill('e2e-client')
  await page.getByLabel('Scopes').fill('echo:read')
  await page.getByRole('button', { name: 'Create client' }).click()
  const key = (await page.getByTestId('plaintext-key').textContent())!.trim()
  expect(key).toMatch(/^pk_live_/)
  await page.getByRole('button', { name: 'I have copied it' }).click()

  // Test request through the real gateway (waits for config propagation).
  await page.goto(`${base}/test?path=/echo/hello&method=GET`)
  await page.getByLabel('API key or access token').fill(key)
  await expect(async () => {
    await page.getByRole('button', { name: 'Send request' }).click()
    await expect(page.getByText(/Gateway answered 200/)).toBeVisible({ timeout: 4000 })
  }).toPass({ timeout: 30_000 })
  // Without a key the gateway refuses with credential_missing.
  await page.getByLabel('API key or access token').fill('')
  await page.getByRole('button', { name: 'Send request' }).click()
  await expect(page.getByText(/Gateway answered 401/)).toBeVisible()

  // Both decisions are in the log (events are batched every 2 s).
  await expect(async () => {
    await page.goto(`${base}/logs`)
    await expect(page.getByRole('table').getByText('credential_missing').first()).toBeVisible({ timeout: 2000 })
  }).toPass({ timeout: 20_000 })
  await expect(page.getByRole('table').getByText('allowed').first()).toBeVisible()

  await page.screenshot({ path: process.env.SHOT_DIR ? `${process.env.SHOT_DIR}/logs.png` : undefined, fullPage: true })
  if (process.env.SHOT_DIR) {
    for (const [w, h, tag] of [[1280, 800, 'd'], [390, 844, 'm']] as const) {
      await page.setViewportSize({ width: w, height: h })
      for (const [name, url] of [['dashboard', `${base}/dashboard`], ['routes', `${base}/routes`], ['clients', `${base}/clients`], ['limits', `${base}/limits`], ['traffic', `${base}/traffic`], ['security', '/app/account/security'], ['billing', '/app/account/billing']] as const) {
        await page.goto(url); await page.screenshot({ path: `${process.env.SHOT_DIR}/${tag}-${name}.png` })
      }
    }
    await page.setViewportSize({ width: 1280, height: 800 })
  }
  // Logout returns to the login page; the session is gone.
  await page.goto(`${base}/dashboard`)
  await page.getByLabel('Account menu').click()
  await page.getByRole('button', { name: 'Log out' }).click()
  await expect(page).toHaveURL(/\/login/)
  await page.goto(`${base}/dashboard`)
  await expect(page).toHaveURL(/\/login\?next=/)
  void context
})
