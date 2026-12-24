import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SafetyService } from '../../src/main/safety/safety-service'
import type { SafetyDeps } from '../../src/main/safety/safety-service'

const make = (file: string): SafetyService =>
  new SafetyService({ settingsFile: file } as unknown as SafetyDeps)

describe('step limit setting', () => {
  it('is 25 by default, stays inside 5..200 and survives a restart', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'steps-')), 's.json')
    const s = make(file)
    expect(s.maxSteps()).toBe(25)
    s.setMaxSteps(1)
    expect(s.maxSteps()).toBe(5)
    s.setMaxSteps(9999)
    expect(s.maxSteps()).toBe(200)
    s.setMaxSteps(60)
    expect(make(file).maxSteps()).toBe(60)
  })
})
