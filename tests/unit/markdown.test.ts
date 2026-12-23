import { describe, expect, it } from 'vitest'
import { parseBlocks, parseInline, safeHref, skillBody } from '../../src/renderer/markdown'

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

describe('chat markdown blocks', () => {
  it('reads a table with alignment and pipes in cells', () => {
    const md =
      '| # | URL | Note |\n|:-:|---|--:|\n| 1 | <https://a.com> | a \\| b |\n| 2 | x | y |\n\nafter'
    expect(parseBlocks(md)).toEqual([
      {
        type: 'table',
        head: ['#', 'URL', 'Note'],
        align: ['center', null, 'right'],
        rows: [
          ['1', '<https://a.com>', 'a | b'],
          ['2', 'x', 'y']
        ]
      },
      { type: 'para', text: 'after' }
    ])
  })

  it('does not take a lone pipe line for a table, and survives a half-streamed one', () => {
    expect(parseBlocks('a | b')).toEqual([{ type: 'para', text: 'a | b' }])
    expect(parseBlocks('| a | b |\n|---|')).toHaveLength(1)
    expect(parseBlocks('| a | b |\n|---|---|')[0]).toMatchObject({ type: 'table', rows: [] })
  })

  it('nests lists by indent and keeps the start number', () => {
    expect(parseBlocks('3. a\n4. b\n   - c\n   - d')[0]).toMatchObject({
      type: 'list',
      ordered: true,
      start: 3,
      items: ['a', 'b']
    })
    expect(parseBlocks('- a\n  - b\n- c')).toEqual([
      { type: 'list', ordered: false, items: ['a', 'b', 'c'], depths: [0, 1, 0] }
    ])
  })

  it('reads quotes, rules and the language of a code fence', () => {
    expect(parseBlocks('> one\n> two\n\n---\n\n```js\nlet a = 1\n```')).toEqual([
      { type: 'quote', blocks: [{ type: 'para', text: 'one two' }] },
      { type: 'hr' },
      { type: 'code', text: 'let a = 1', lang: 'js' }
    ])
  })

  it('keeps line breaks in chat paragraphs and tolerates an unclosed fence', () => {
    expect(parseBlocks('a\nb', { breaks: true })).toEqual([{ type: 'para', text: 'a\nb' }])
    expect(parseBlocks('```\nconst x')).toEqual([{ type: 'code', text: 'const x' }])
  })
})

describe('inline markdown', () => {
  const text = (v: string) => ({ t: 'text', v })

  it('reads bold, italic, strike and code, nested', () => {
    expect(parseInline('a **b *c*** `d*e*` ~~f~~')).toEqual([
      text('a '),
      { t: 'bold', c: [text('b '), { t: 'em', c: [text('c')] }] },
      text(' '),
      { t: 'code', v: 'd*e*' },
      text(' '),
      { t: 'del', c: [text('f')] }
    ])
  })

  it('makes links from [text](url), <url> and bare addresses', () => {
    expect(parseInline('[Node](https://nodejs.org/en) and <https://a.com/x>')).toEqual([
      { t: 'link', href: 'https://nodejs.org/en', c: [text('Node')] },
      text(' and '),
      { t: 'link', href: 'https://a.com/x', c: [text('https://a.com/x')] }
    ])
    expect(parseInline('see https://a.com/p?q=1, then (https://b.com/x).')).toEqual([
      text('see '),
      { t: 'link', href: 'https://a.com/p?q=1', c: [text('https://a.com/p?q=1')] },
      text(', then ('),
      { t: 'link', href: 'https://b.com/x', c: [text('https://b.com/x')] },
      text(').')
    ])
  })

  it('never links javascript:, file: or data: addresses', () => {
    for (const u of ['javascript:alert(1)', 'file:///C:/x', 'data:text/html,hi']) {
      const nodes = parseInline(`[x](${u}) <${u}> ${u}`)
      expect(nodes.some((n) => n.t === 'link')).toBe(false)
    }
    expect(safeHref('javascript:alert(1)')).toBeNull()
    expect(safeHref('https://a.com')).toBe('https://a.com/')
  })

  it('leaves snake_case words, math stars and half-written markers alone', () => {
    expect(parseInline('use my_var_name and 2 * 3 * 4')).toEqual([
      text('use my_var_name and 2 * 3 * 4')
    ])
    expect(parseInline('**half and `open')).toEqual([text('**half and `open')])
  })

  it('unescapes backslashed markers', () => {
    expect(parseInline('\\*not italic\\*')).toEqual([text('*not italic*')])
  })
})
