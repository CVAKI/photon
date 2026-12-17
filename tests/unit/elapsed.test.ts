import { describe, expect, it } from 'vitest'
import { fmtElapsed } from '../../src/renderer/useElapsed'

describe('fmtElapsed', () => {
  it('formats short, medium and long waits', () => {
    expect(fmtElapsed(300)).toBe('0.3s')
    expect(fmtElapsed(9_900)).toBe('9.9s')
    expect(fmtElapsed(37_400)).toBe('37s')
    expect(fmtElapsed(65_000)).toBe('1m 05s')
    expect(fmtElapsed(-5)).toBe('0.0s')
  })
})
