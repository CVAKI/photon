import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { detectChecks, smokeCommands } from '../../src/main/agent/verifier'

describe('detectChecks', () => {
  let dir: string
  afterEach(() => rmSync(dir, { recursive: true, force: true }))
  const root = (): string => (dir = mkdtempSync(join(tmpdir(), 'photon-verify-')))

  it('reads test, typecheck and lint scripts from package.json', async () => {
    const r = root()
    writeFileSync(
      join(r, 'package.json'),
      JSON.stringify({ scripts: { test: 'vitest run', lint: 'eslint .', build: 'tsc' } })
    )
    const plan = await detectChecks(r)
    expect(plan).toEqual({
      enabled: true,
      commands: [
        { name: 'test', command: 'npm run test' },
        { name: 'lint', command: 'npm run lint' },
        { name: 'build', command: 'npm run build' }
      ]
    })
  })

  it('finds pytest from requirements.txt', async () => {
    const r = root()
    writeFileSync(join(r, 'requirements.txt'), 'pytest==8.0\n')
    const plan = await detectChecks(r)
    expect(plan.commands).toEqual([{ name: 'test', command: 'python -m pytest -q' }])
  })

  it('returns no commands for an unrecognized project', async () => {
    const r = root()
    writeFileSync(join(r, 'README.md'), 'hi')
    const plan = await detectChecks(r)
    expect(plan).toEqual({ enabled: true, commands: [] })
  })

  it('a project file can turn checks off, or replace them entirely', async () => {
    const r = root()
    writeFileSync(join(r, 'package.json'), JSON.stringify({ scripts: { test: 'vitest run' } }))
    writeFileSync(join(r, 'photon.verify.json'), JSON.stringify({ enabled: false }))
    expect(await detectChecks(r)).toEqual({ enabled: false, commands: [] })

    mkdirSync(join(r, 'again'))
    writeFileSync(
      join(r, 'photon.verify.json'),
      JSON.stringify({ commands: [{ name: 'smoke', command: 'echo ok' }] })
    )
    expect(await detectChecks(r)).toEqual({
      enabled: true,
      commands: [{ name: 'smoke', command: 'echo ok' }]
    })
  })
})

it('syntax-checks edited scripts when a project has no tests', () => {
  expect(smokeCommands(["a b's.js", 'x.py', 'r1.txt']).map((c) => c.command)).toEqual([
    "node --check 'a b''s.js'",
    "python -m py_compile 'x.py'"
  ])
})
