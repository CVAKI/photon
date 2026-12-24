import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
  existsSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ToolRegistry } from '../../src/main/agent/tools'
import { FileTools, retryBusy } from '../../src/main/workspace/file-tools'
import { WorkspaceService } from '../../src/main/workspace/workspace-service'

let base: string
let root: string
let outside: string
let ws: WorkspaceService
let readOnly: string
let approve: () => Promise<boolean>
let calls: Record<string, unknown>[]
let tools: ToolRegistry

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'photon-ws-'))
  root = join(base, 'ws')
  outside = join(base, 'outside')
  mkdirSync(outside)
  readOnly = join(base, 'tools')
  mkdirSync(readOnly)
  writeFileSync(join(readOnly, 'readme.txt'), 'installed tool')
  writeFileSync(join(outside, 'secret.txt'), 'secret')
  ws = new WorkspaceService(join(base, 'cfg', 'workspace.json'), root)
  approve = () => Promise.resolve(false)
  calls = []
  const terminal = {
    call: (c: unknown) => {
      calls.push(c as Record<string, unknown>)
      return Promise.resolve({ ok: true, text: '' })
    },
    interrupt: () => {}
  }
  const files = new FileTools(ws, () => approve(), [readOnly])
  tools = new ToolRegistry(terminal, files, () => ws.root())
})
afterEach(() => rmSync(base, { recursive: true, force: true }))

const run = (name: string, args: object) => tools.execute(name, args)

describe('path jail', () => {
  it.each([
    '../x.txt',
    '..\\..\\x'.replaceAll('\\', '/'),
    '//server/share/x',
    '\\\\?\\C:\\x',
    'CON',
    'sub/nul.txt',
    'a.txt:stream',
    'trailing./x'
  ])('refuses %s', async (path) => {
    const r = await run('write_file', { path, content: 'x' })
    expect(r.ok).toBe(false)
  })

  it('refuses a link that leads outside, for reading and for new files', async () => {
    symlinkSync(outside, join(root, 'link'), 'junction')
    expect((await run('read_file', { path: 'link/secret.txt' })).ok).toBe(false)
    expect((await run('write_file', { path: 'link/new.txt', content: 'x' })).ok).toBe(false)
    expect(existsSync(join(outside, 'new.txt'))).toBe(false)
  })

  it('marks a refusal so the runtime can end the turn', async () => {
    expect((await run('write_file', { path: '../x', content: 'x' })).refused).toBe(true)
    expect((await run('read_file', { path: 'missing' })).refused).toBeUndefined()
  })

  it('refuses a dangling link', async () => {
    symlinkSync(join(outside, 'missing'), join(root, 'dangling'), 'junction')
    expect((await run('write_file', { path: 'dangling', content: 'x' })).ok).toBe(false)
    expect(existsSync(join(outside, 'missing'))).toBe(false)
  })

  it('accepts an allowed folder once the user added it', async () => {
    const path = join(outside, 'secret.txt')
    expect((await run('read_file', { path })).ok).toBe(false)
    expect((await run('read_file', { path })).text).toContain('Do not use a different path')
    ws.addAllowed(outside)
    expect((await run('read_file', { path })).text).toContain('secret')
  })
})

describe('file tools', () => {
  it('scaffolds, edits, lists and searches a multi-file project', async () => {
    await run('write_file', { path: 'app/src/a.js', content: 'const a = 1\r\nconst b = 2\r\n' })
    await run('write_file', { path: 'app/readme.md', content: 'hello' })
    const edit = await run('edit_file', {
      path: 'app/src/a.js',
      oldText: 'a = 1\nconst b = 2',
      newText: "a = '$&'\nconst b = 3"
    })
    expect(edit.ok).toBe(true)
    expect(readFileSync(join(root, 'app/src/a.js'), 'utf8')).toBe(
      "const a = '$&'\r\nconst b = 3\r\n"
    )
    expect((await run('list_dir', { path: 'app' })).text).toContain('src/\nreadme.md')
    expect((await run('search_files', { query: 'B = 3' })).text).toMatch(/a\.js:2: const b = 3/)
    expect((await run('read_file', { path: 'app/src/a.js', startLine: 2 })).text).toContain(
      'lines 2-2 of 2'
    )
  })

  it('edit_file fails on no match and on several, and changes nothing', async () => {
    await run('write_file', { path: 'f.txt', content: 'x x' })
    const none = await run('edit_file', { path: 'f.txt', oldText: 'y', newText: 'z' })
    const two = await run('edit_file', { path: 'f.txt', oldText: 'x', newText: 'z' })
    expect(none.ok || two.ok).toBe(false)
    expect(none.text).toContain('not found')
    expect(two.text).toContain('2 places')
    expect(readFileSync(join(root, 'f.txt'), 'utf8')).toBe('x x')
  })

  it('deletes only with approval, and not after Stop', async () => {
    const file = join(root, 'f.txt')
    writeFileSync(file, 'x')
    expect((await run('delete_file', { path: 'f.txt' })).ok).toBe(false)
    approve = () => {
      tools.interrupt()
      return Promise.resolve(true)
    }
    expect((await run('delete_file', { path: 'f.txt' })).ok).toBe(false)
    expect(existsSync(file)).toBe(true)
    approve = () => Promise.resolve(true)
    expect((await run('delete_file', { path: 'f.txt' })).ok).toBe(true)
    expect(existsSync(file)).toBe(false)
  })

  it('retries a locked file', async () => {
    let tries = 0
    const busy = () => {
      if (++tries < 3) return Promise.reject(Object.assign(new Error('busy'), { code: 'EBUSY' }))
      return Promise.resolve('ok')
    }
    await expect(retryBusy(busy, [1, 1, 1])).resolves.toBe('ok')
  })

  it('runs commands in the workspace unless a folder is given', async () => {
    await run('run_command', { command: 'dir' })
    await run('run_command', { command: 'dir', cwd: 'C:\\x' })
    expect(calls.map((c) => c['cwd'])).toEqual([ws.root(), 'C:\\x'])
  })
})

describe('workspace', () => {
  it('keeps the folders between sessions and refuses a whole drive', () => {
    ws.setRoot(outside)
    ws.addAllowed(root)
    const next = new WorkspaceService(join(base, 'cfg', 'workspace.json'), root)
    expect(next.info()).toEqual(ws.info())
    expect(() => next.setRoot('/')).toThrow()
  })
})

describe('read-only tools folder', () => {
  it('can be read and listed, searched, but never changed', async () => {
    const file = join(readOnly, 'readme.txt')
    expect((await run('read_file', { path: file })).text).toContain('installed tool')
    expect((await run('list_dir', { path: readOnly })).text).toContain('readme.txt')
    expect((await run('search_files', { query: 'installed', path: readOnly })).text).toContain(
      'readme.txt'
    )
    const w = await run('write_file', { path: file, content: 'x' })
    expect(w.ok).toBe(false)
    expect(w.text).toContain('read-only')
    expect((await run('write_file', { path: 'plain.txt', content: 'x' })).ok).toBe(true)
    expect((await run('edit_file', { path: file, oldText: 'installed', newText: 'x' })).ok).toBe(
      false
    )
    expect((await run('delete_file', { path: file })).ok).toBe(false)
  })
  it('does not open other folders outside the workspace', async () => {
    expect((await run('read_file', { path: join(outside, 'secret.txt') })).ok).toBe(false)
  })
})

it('edit_file works on a file with mixed line endings', async () => {
  const file = join(ws.root(), 'mixed.js')
  writeFileSync(file, 'const a = 1\nif (a) go()\r\n')
  const out = await run('edit_file', {
    path: 'mixed.js',
    oldText: 'const a = 1\nif (a) go()',
    newText: 'const a = 2\nif (a) go()'
  })
  expect(out.ok).toBe(true)
  expect(readFileSync(file, 'utf8')).toBe('const a = 2\r\nif (a) go()\r\n')
})
