import { defineConfig } from '@playwright/test'

// The suite expects a running console (WEB_URL) and gateway; see README. It drives real pages in Chromium.
export default defineConfig({
  testDir: 'e2e',
  timeout: 90_000,
  workers: 1,
  reporter: 'list',
  use: { baseURL: process.env.WEB_URL ?? 'http://localhost:3000', trace: 'off' },
})
