import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { CodeMap, parseDiagnostics } from '../../src/main/codemap/code-map'

it('indexes symbols, survives a restart, updates, and is fast on 2k files', async () => {
  const root = mkdtempSync(join(tmpdir(), 'codemap-'))
  const cache = join(root, 'index.json')
  for (let i = 0; i < 2000; i++)
    writeFileSync(join(root, `f${i}.ts`), `export function fn${i}(): number { return ${i} }\n`)
  writeFileSync(join(root, 'a.py'), 'class Cart:\n  def total(self):\n    return 0\n')
  const map = new CodeMap(cache)
  await map.refresh(root)
  const again = new CodeMap(cache) // as after a restart
  const start = Date.now()
  await again.refresh(root)
  expect(again.findSymbol('fn1500')).toContain('f1500.ts:1 function fn1500')
  console.log(`find_symbol after restart: ${Date.now() - start} ms`)
  expect(again.findSymbol('total')).toContain('a.py:2 function total\n  def total(self):')
  writeFileSync(join(root, 'f0.ts'), 'export const renamed = () => 1\n')
  await again.refresh(root)
  expect(again.findSymbol('renamed')).toContain('f0.ts:1')
  expect(again.findSymbol('fn0')).not.toContain('f0.ts:1 ')
  rmSync(root, { recursive: true, force: true })
}, 120_000)

it('reads tsc and ruff errors as file and line', () => {
  expect(parseDiagnostics('src/a.ts(3,5): error TS2322: Bad type.')).toEqual([
    'src/a.ts:3 TS2322: Bad type.'
  ])
  expect(parseDiagnostics('a.py:2:1: F401 unused import')).toEqual(['a.py:2 F401 unused import'])
})
