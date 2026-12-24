import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/e2e',
  workers: 1, // one desktop app at a time
  timeout: 90_000,
  expect: { timeout: 20_000 },
  reporter: 'list'
})
