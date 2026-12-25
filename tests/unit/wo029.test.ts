import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { resolvesPrivate, urlProblem } from '../../src/main/web/url-policy'
import { PreviewServer, previewPath } from '../../src/main/web/preview-server'

it('refuses files, other schemes and private addresses', () => {
  for (const bad of [
    'file:///C:/x',
    'http://example.com',
    'javascript:1',
    'https://localhost',
    'https://192.168.1.1',
    'https://127.1',
    'https://[::1]',
    'https://[::ffff:127.0.0.1]'
  ])
    expect(urlProblem(bad), bad).not.toBeNull()
  expect(urlProblem('https://nodejs.org/en')).toBeNull()
})

it('serves the workspace on loopback, without dot files, and stops', async () => {
  const root = mkdtempSync(join(tmpdir(), 'preview-'))
  writeFileSync(join(root, 'index.html'), '<h1>hi</h1>')
  writeFileSync(join(root, '.env'), 'SECRET=1')
  const server = new PreviewServer()
  const origin = await server.start(root)
  expect(await (await fetch(`${origin}/`)).text()).toContain('hi')
  expect((await fetch(`${origin}/.env`)).status).toBe(404)
  expect((await fetch(`${origin}/%2e%2e%2f%2e%2e%2fetc/passwd`)).status).toBe(404)
  server.stop()
  await expect(fetch(`${origin}/`)).rejects.toThrow()
  rmSync(root, { recursive: true, force: true })
})

it('finds the file whatever form the model gives the path in', () => {
  const root = mkdtempSync(join(tmpdir(), 'ws-'))
  writeFileSync(join(root, 'page.html'), 'x')
  const name = root.split(/[\\/]/).pop()!
  for (const t of ['page.html', './page.html', `/${name}/page.html`, join(root, 'page.html')])
    expect(previewPath(t, root), t).toBe('page.html')
  expect(() => previewPath('missing.html', root)).toThrow('No such file')
  expect(() => previewPath('../page.html', root)).toThrow('No such file')
  rmSync(root, { recursive: true, force: true })
})

it('refuses names that point at the local network', async () => {
  const to = (address: string) => async () => [{ address, family: 4 }]
  expect(await resolvesPrivate('https://a.example', to('192.168.1.5'))).toBe(true)
  expect(await resolvesPrivate('https://a.example', to('93.184.216.34'))).toBe(false)
})
