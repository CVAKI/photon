import { describe, expect, it } from 'vitest'
import { describeNotice } from '../../src/renderer/notice'

describe('describeNotice', () => {
  it('turns the memory line into a label with details', () => {
    expect(
      describeNotice(
        'Memory used: [mem:1] I like tabs not spaces in JavaScript soo.. · Last chat: Search the web'
      )
    ).toEqual({
      kind: 'memory-used',
      label: 'Used 1 memory · continued from last chat',
      items: ['I like tabs not spaces in JavaScript soo…', 'Last chat: Search the web']
    })
    expect(describeNotice('Memory used: [mem:1] a · [mem:2] b')).toMatchObject({
      label: 'Used 2 memories',
      items: ['a', 'b']
    })
    expect(describeNotice('Last chat: Fix the bug')).toMatchObject({
      label: 'Continued from last chat'
    })
  })

  it('sorts the other lines', () => {
    expect(describeNotice('Memory chat summary updated')).toEqual({
      kind: 'memory',
      text: 'Chat summary updated'
    })
    expect(describeNotice('Memory learned: x')).toEqual({ kind: 'memory', text: 'Learned: x' })
    expect(describeNotice('Not sure about that. Searching the web to check.').kind).toBe('web')
    expect(describeNotice('Older messages were condensed to save context.').kind).toBe('info')
  })
})
