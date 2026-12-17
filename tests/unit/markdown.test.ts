import { describe, expect, it } from 'vitest'
import { parseBlocks, skillBody } from '../../src/renderer/markdown'

describe('skill markdown', () => {
  it('drops the front-matter and splits the blocks', () => {
    const body = skillBody(
      '---\nname: a\ndescription: b\n---\n# T\n\n1. one\n2. two\n\n```\n- not a list\n```\n'
    )
    expect(parseBlocks(body)).toEqual([
      { type: 'heading', level: 1, text: 'T' },
      { type: 'list', ordered: true, items: ['one', 'two'] },
      { type: 'code', text: '- not a list' }
    ])
  })
})
