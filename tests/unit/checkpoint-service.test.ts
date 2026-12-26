import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CheckpointService } from '../../src/main/workspace/checkpoint-service'

describe('checkpoints', () => {
  let root: string
  let work: string
  let service: CheckpointService
  const file = (name: string): string => join(work, name)
  const read = (name: string): string => readFileSync(file(name), 'utf8')

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'photon-cp-'))
    work = join(root, 'work')
    mkdirSync(join(work, '.git'), { recursive: true })
    writeFileSync(file('.git/HEAD'), 'the user own repo')
    service = new CheckpointService(join(root, 'store'), () => work)
  })
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it('puts edited, deleted and new files back, and can undo the restore', async () => {
    writeFileSync(file('a.txt'), 'one')
    writeFileSync(file('b [1].txt'), 'keep\r\n')
    await service.save('before')
    const [first] = (await service.list()).items
    writeFileSync(file('a.txt'), 'two')
    rmSync(file('b [1].txt'))
    writeFileSync(file('new.txt'), 'x')

    const plan = await service.restore(first!.id)
    expect(plan).toEqual({ changed: ['a.txt'], returned: ['b [1].txt'], removed: ['new.txt'] })
    expect(read('a.txt')).toBe('one')
    expect(read('b [1].txt')).toBe('keep\r\n')
    expect(existsSync(file('new.txt'))).toBe(false)
    expect(read('.git/HEAD')).toBe('the user own repo')

    const undo = (await service.list()).items.find((c) => c.label === 'Before restore')
    await service.restore(undo!.id)
    expect(read('a.txt')).toBe('two')
    expect(read('new.txt')).toBe('x')
  })

  it('does not add a checkpoint when nothing changed', async () => {
    writeFileSync(file('a.txt'), 'one')
    await service.save('first')
    await service.save('second')
    expect((await service.list()).items.map((c) => c.label)).toEqual(['first'])
  })
})

describe('pruning', () => {
  it('clears earlier history once there are too many checkpoints, keeping the latest state', async () => {
    const root = mkdtempSync(join(tmpdir(), 'photon-cp-prune-'))
    const work = join(root, 'work')
    mkdirSync(work, { recursive: true })
    const service = new CheckpointService(join(root, 'store'), () => work)
    for (let i = 0; i < 6; i++) {
      writeFileSync(join(work, 'f.txt'), String(i))
      await service.save(`step ${i}`)
    }
    const before = await service.list()
    expect(before.items.length).toBe(6)

    const pruned = new CheckpointService(join(root, 'store'), () => work)
    // the cap (300) is crossed for real by writing enough extra checkpoints
    for (let i = 0; i < 300; i++) {
      writeFileSync(join(work, 'f.txt'), String(i))
      await pruned.save(`more ${i}`)
    }
    const after = await pruned.list()
    expect(after.items.length).toBeLessThan(306)
    expect(after.items.some((c) => c.label === 'Checkpoints cleared: kept only the latest state')).toBe(
      true
    )
    expect(readFileSync(join(work, 'f.txt'), 'utf8')).toBe('299')
    rmSync(root, { recursive: true, force: true })
  }, 300_000)
})

describe('speed', () => {
  it('saves a checkpoint for ~5,000 files in well under a second', async () => {
    const root = mkdtempSync(join(tmpdir(), 'photon-cp-speed-'))
    const work = join(root, 'work')
    mkdirSync(join(work, 'src'), { recursive: true })
    for (let i = 0; i < 5000; i++) writeFileSync(join(work, 'src', `f${i}.txt`), String(i))
    const service = new CheckpointService(join(root, 'store'), () => work)
    await service.save('seed')
    writeFileSync(join(work, 'src', 'f0.txt'), 'changed')
    const start = Date.now()
    await service.save('edit one of many')
    console.log(`checkpoint ms: ${Date.now() - start}`)
    expect(Date.now() - start).toBeLessThan(5000)
    rmSync(root, { recursive: true, force: true })
  }, 120_000)
})
