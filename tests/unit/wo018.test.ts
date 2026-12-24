import { describe, expect, it } from 'vitest'
import { applyHunks, hunksOf } from '../../src/shared/hunks'
import { ASKS_FOR_PLAN } from '../../src/main/agent/loop'

describe('WO-018 hunks', () => {
  const before = 'a\nb\nc\nd\ne'
  const after = 'A\nb\nc\nd\nE\nf'
  it('splits separate changes and applies only the accepted ones', () => {
    expect(hunksOf(before, after)).toHaveLength(2)
    expect(applyHunks(before, after, [0])).toBe('A\nb\nc\nd\ne')
    expect(applyHunks(before, after, [1])).toBe('a\nb\nc\nd\nE\nf')
    expect(applyHunks(before, after, [0, 1])).toBe(after)
    expect(applyHunks(before, after, [])).toBe(before)
  })
  it('keeps Windows line endings and the last newline', () => {
    expect(applyHunks('a\r\nb\r\n', 'a\nx\n', [0])).toBe('a\r\nx\r\n')
  })
  it('knows when only a plan was asked for', () => {
    expect(ASKS_FOR_PLAN.test('Plan first: add a cart total')).toBe(true)
    expect(ASKS_FOR_PLAN.test('fix the plan card')).toBe(false)
  })
})
