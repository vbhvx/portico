import { test } from '@playwright/test'

// Screenshots of the public pages for a manual visual check. Runs only when SHOT_DIR is set.
test.skip(!process.env.SHOT_DIR, 'set SHOT_DIR to capture screenshots')
for (const [w, h, tag] of [[1280, 800, 'd'], [390, 844, 'm']] as const) {
  test(`public pages ${tag}`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h })
    for (const [name, url] of [['landing', '/'], ['explore', '/explore'], ['pricing', '/pricing'], ['docs', '/docs/management-api'], ['login', '/login'], ['signup', '/signup?plan=team']] as const) {
      await page.goto(url); await page.waitForTimeout(1800)
      await page.screenshot({ path: `${process.env.SHOT_DIR}/${tag}-${name}.png`, fullPage: name === 'landing' })
    }
  })
}
