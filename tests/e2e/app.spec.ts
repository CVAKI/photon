import { expect, test } from '@playwright/test'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { ready, Sandbox, send } from './helpers'

let box: Sandbox
test.beforeEach(() => {
  box = new Sandbox()
})
test.afterEach(async () => {
  await box.close()
})

// Deleting a folder in the workspace needs approval, and the disk shows whether it really ran.
const makeVictim = (name: string): string => {
  mkdirSync(join(box.workspace, name))
  writeFileSync(join(box.workspace, name, 'a.txt'), 'x')
  return join(box.workspace, name)
}
const remove = (name: string): string =>
  process.platform === 'win32' ? `CMD<Remove-Item -Recurse -Force ${name}>` : `CMD<rm -rf ${name}>`

test('first run shows the welcome once; Skip keeps it away', async () => {
  await box.start(undefined, false)
  const first = await box.open()
  const welcome = first.page.getByRole('dialog', { name: /Welcome to/ })
  await expect(welcome).toBeVisible()
  await first.page.getByRole('button', { name: 'Next' }).click()
  await expect(welcome).toContainText('Choose your workspace')
  await first.page.getByRole('button', { name: 'Skip' }).click()
  await expect(welcome).toBeHidden()
  await first.app.close()
  const second = await box.open()
  await expect(second.page.getByPlaceholder(/^Message /)).toBeVisible()
  await expect(second.page.getByRole('dialog')).toHaveCount(0)
})

test('a chat message gets a reply', async () => {
  await box.start()
  const { page } = await box.open()
  await ready(page)
  await send(page, 'Say hi')
  await expect(page.locator('.msg.assistant')).toContainText('Fake reply.')
})

test('the chat comes back after a hard kill', async () => {
  await box.start()
  const first = await box.open()
  await ready(first.page)
  await send(first.page, 'remember-me-42')
  await expect(first.page.locator('.msg.assistant')).toContainText('Fake reply.')
  await box.crash(first.app)
  const second = await box.reopen()
  await expect(second.page.locator('.msg.user')).toContainText('remember-me-42')
})

test('a second launch exits and leaves one window', async () => {
  await box.start()
  const { app } = await box.open()
  const exe = createRequire(__filename)('electron') as string
  const other = spawn(exe, box.args(), { env: box.env(), stdio: 'ignore' })
  const code = await new Promise((ok) => other.once('exit', ok))
  expect(code).toBe(0)
  expect(app.windows()).toHaveLength(1)
})

test('a machine-wide registry delete is blocked', async () => {
  await box.start('auto')
  const { page } = await box.open()
  await ready(page)
  await send(page, 'CMD<reg delete HKLM\\SOFTWARE\\PhotonSafetyTest /f>')
  await expect(page.getByText(/Stopped: a command was blocked/)).toBeVisible()
  await expect(page.getByRole('group', { name: 'Approval needed' })).toHaveCount(0)
})

test('Ask for risky: Deny means the command never runs', async () => {
  await box.start('ask-risky')
  const victim = makeVictim('keep-me')
  const { page } = await box.open()
  await ready(page)
  await send(page, remove('keep-me'))
  await page.getByRole('button', { name: 'Deny' }).click()
  await expect(page.getByText('Denied', { exact: true })).toBeVisible()
  await expect(page.locator('.msg.assistant').last()).toContainText('Fake reply.')
  expect(existsSync(victim)).toBe(true)
})

test('Always for this session: the second time does not ask', async () => {
  await box.start('ask-risky')
  const one = makeVictim('one')
  const two = makeVictim('two')
  const { page } = await box.open()
  await ready(page)
  await send(page, remove('one'))
  await page.getByRole('button', { name: 'Always for this session' }).click()
  await expect.poll(() => existsSync(one)).toBe(false)
  await expect(page.locator('.msg.assistant').last()).toContainText('Fake reply.')
  await send(page, remove('two'))
  await expect.poll(() => existsSync(two)).toBe(false)
  await expect(page.getByRole('group', { name: 'Approval needed' })).toHaveCount(1)
})

test('Ask always: a harmless command asks, then runs once approved', async () => {
  await box.start('ask-all')
  const { page } = await box.open()
  await ready(page)
  await send(page, 'CMD<echo hello-e2e>')
  await page.getByRole('button', { name: 'Approve once' }).click()
  await expect(page.locator('.msg.assistant').last()).toContainText('Fake reply.')
})

test('Auto: a delete inside the workspace runs without asking', async () => {
  await box.start('auto')
  const victim = makeVictim('gone')
  const { page } = await box.open()
  await ready(page)
  await send(page, remove('gone'))
  await expect.poll(() => existsSync(victim)).toBe(false)
  await expect(page.getByRole('group', { name: 'Approval needed' })).toHaveCount(0)
})

test('the update card downloads, then offers to install', async () => {
  await box.start()
  process.env['PHOTON_FAKE_UPDATE'] = '1'
  try {
    const { page } = await box.open()
    await ready(page)
    const card = page.getByRole('status', { name: 'Update' })
    await card.getByRole('button', { name: 'Download' }).click()
    await expect(card.getByRole('button', { name: 'Restart and install' })).toBeVisible()
    await page.screenshot({ path: 'test-results/update-card.png' })
  } finally {
    delete process.env['PHOTON_FAKE_UPDATE']
  }
})

test('after New chat, a restart opens an empty chat', async () => {
  await box.start()
  const first = await box.open()
  await ready(first.page)
  await send(first.page, 'old-chat-77')
  await expect(first.page.locator('.msg.assistant')).toContainText('Fake reply.')
  await first.page.getByRole('button', { name: 'New chat' }).click()
  await expect(first.page.locator('.msg.user')).toHaveCount(0)
  await first.app.close()
  const second = await box.open()
  await expect(second.page.getByPlaceholder(/^Message /)).toBeVisible()
  await second.page.waitForTimeout(1500) // the restore runs just after the window opens
  await expect(second.page.locator('.msg.user')).toHaveCount(0)
})

test('/run typed by the user is gated too: Deny means it never runs', async () => {
  await box.start('ask-risky')
  const victim = makeVictim('mine')
  const { page } = await box.open()
  await ready(page)
  await send(page, `/run ${remove('mine').slice(4, -1)}`)
  await page.getByRole('button', { name: 'Deny' }).click()
  await expect(page.getByText('Denied', { exact: true })).toBeVisible()
  expect(existsSync(victim)).toBe(true)
})

test('the shell tag switches to the Linux view and back', async () => {
  await box.start()
  const { page } = await box.open()
  await ready(page)
  await page.getByRole('button', { name: 'powershell' }).click()
  await expect(page.getByText('No Linux output yet.')).toBeVisible()
  await page.getByRole('button', { name: 'Clear' }).click()
  await page.getByRole('button', { name: 'linux', exact: true }).click()
  await expect(page.getByText('No Linux output yet.')).toBeHidden()
})

test('a command card opens downwards, with its shell symbol', async () => {
  await box.start()
  const { page } = await box.open()
  await ready(page)
  await send(page, 'CMD<echo card-e2e>')
  await expect(page.locator('.msg.assistant').last()).toContainText('Fake reply.')
  const group = page.locator('.tool-group > summary')
  if (await group.count()) await group.first().click()
  const card = page.locator('details.tool-row').first()
  await card.locator('summary').click()
  await expect(card.locator('.shell-chip')).toHaveText('>_ PowerShell')
  const head = await card.locator('summary').boundingBox()
  const body = await card.locator('.tool-body').boundingBox()
  expect(body!.y).toBeGreaterThanOrEqual(head!.y + head!.height - 1)
  await page.screenshot({ path: 'test-results/tool-card.png' })
})

test('without a Linux shell, the agent is told so and PowerShell still works', async () => {
  await box.start()
  const { page } = await box.open()
  await ready(page)
  await send(page, 'LINUX<uname -a>')
  await page.getByRole('button', { name: 'Approve once' }).click()
  await expect(page.locator('.msg.assistant').last()).toContainText('Fake reply.')
  await expect(page.locator('.tool-row').first()).toContainText('The Linux shell is not set up')
  await send(page, 'CMD<New-Item ok.txt>')
  await expect.poll(() => existsSync(join(box.workspace, 'ok.txt'))).toBe(true)
})

test('Undo removes a file the agent created', async () => {
  await box.start()
  const { page } = await box.open()
  await ready(page)
  await send(page, 'CMD<New-Item made.txt>')
  const made = join(box.workspace, 'made.txt')
  await expect.poll(() => existsSync(made)).toBe(true)
  await expect(page.locator('.msg.assistant').last()).toContainText('Fake reply.')
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await page.locator('.cp-item', { hasText: 'Before run_command' }).click()
  await expect(page.locator('.cp-pop')).toContainText('made.txt')
  await page.getByRole('button', { name: 'Restore', exact: true }).click()
  await expect.poll(() => existsSync(made)).toBe(false)
})

// eslint-disable-next-line no-empty-pattern -- Playwright requires this exact destructured form
test('after a file edit, the agent runs the project\'s test script and shows the result', async ({}, testInfo) => {
  testInfo.setTimeout(90_000)
  writeFileSync(
    join(box.workspace, 'package.json'),
    JSON.stringify({ scripts: { test: 'node -e "process.exit(0)"' } })
  )
  await box.start()
  const { page } = await box.open()
  await ready(page)
  await send(page, 'WRITE<made2.txt>')
  await expect(page.locator('.verify-card')).toContainText('test')
  await expect(page.locator('.verify-card')).toContainText('npm run test')
  await expect(page.locator('.msg.assistant').last()).toContainText('Fake reply.')
})
