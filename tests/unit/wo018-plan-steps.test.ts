import { describe, expect, it } from 'vitest'
import { planSteps } from '../../src/shared/work-mode'

describe('plan steps', () => {
  it('keeps the indented lines under a step', () => {
    const text =
      '1. Read cart.js  \r\n2. Add tests:  \r\n   a. empty cart\r\n\r\n   b. full cart\r\n3. Run them\r\n\r\nShall I go on?'
    expect(planSteps(text)).toEqual([
      'Read cart.js',
      'Add tests:   a. empty cart b. full cart',
      'Run them'
    ])
  })
})
