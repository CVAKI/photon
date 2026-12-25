import { defineConfig } from '@playwright/test'

// Real-model work-order suite: slow, uses your keys (and credit, on paid models).
export default defineConfig({
  testDir: 'tests/woe2e',
  workers: 1,
  timeout: 8 * 60_000,
  expect: { timeout: 30_000 },
  reporter: [['list'], ['html', { outputFolder: 'woe2e-report', open: 'never' }]]
})
