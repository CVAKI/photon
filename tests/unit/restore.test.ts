import { describe, expect, it } from 'vitest'
import { NUDGE, WEB_NUDGE } from '../../src/shared/internal-messages'
import { restoredItems } from '../../src/renderer/restore'

describe('restoring a saved chat', () => {
  let n = 0
  const id = (): string => `r${n++}`

  it('shows a saved verification report as the checks card, not as something you typed', () => {
    const report =
      '[Verification, round 1 of 2]\nPASS — test: npm run test\n[exit code 0]\nPASS adds\n\n1 passed\n\nFAIL — lint: npm run lint\nbad\n\nSome checks failed. Fix it.'
    const [card] = restoredItems([{ role: 'user', content: report }], id)
    expect(card).toMatchObject({
      kind: 'verify',
      round: 1,
      results: [
        {
          ok: true,
          name: 'test',
          command: 'npm run test',
          summary: '[exit code 0]\nPASS adds\n\n1 passed'
        },
        { ok: false, name: 'lint', command: 'npm run lint', summary: 'bad' }
      ]
    })
  })

  it('hides the nudges and keeps real messages', () => {
    const items = restoredItems(
      [
        { role: 'user', content: 'hi' },
        { role: 'user', content: NUDGE },
        { role: 'user', content: WEB_NUDGE },
        { role: 'assistant', content: 'hello' }
      ],
      id
    )
    expect(items.map((i) => i.kind)).toEqual(['user', 'assistant'])
  })
})

describe('restoring tool cards', () => {
  it('brings a saved tool call back as a finished card', () => {
    const [card] = restoredItems(
      [{ role: 'tool', name: 'read_file', args: '{}', content: 'text', ms: 5 }],
      () => 'x'
    )
    expect(card).toMatchObject({ kind: 'tool', status: 'ok', output: 'text' })
  })
})
