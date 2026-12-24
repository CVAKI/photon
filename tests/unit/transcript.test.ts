import { describe, expect, it } from 'vitest'
import { bufferToText, chatToText, type BufferLike } from '../../src/renderer/transcript'
import type { ChatItem } from '../../src/renderer/store/chat'

describe('chatToText', () => {
  const items: ChatItem[] = [
    { kind: 'user', id: '1', text: 'make hello.js' },
    { kind: 'assistant', id: '2', text: 'On it.', streaming: false },
    {
      kind: 'tool',
      id: '3',
      name: 'run_command',
      args: '{"command":"node hello.js"}',
      status: 'ok',
      output: 'hi\n```inner```\nexit 0'
    },
    { kind: 'tool', id: '4', name: 'run_command', args: 'not json', status: 'running' },
    { kind: 'notice', id: '5', text: 'Step limit', tone: 'error' },
    {
      kind: 'approval',
      id: '6',
      requestId: 'r6',
      tool: 'run_command',
      action: 'rm -r x',
      reason: 'risky',
      category: 'delete',
      canAlways: true,
      decision: 'deny'
    },
    {
      kind: 'verify',
      id: '7',
      round: 1,
      results: [{ name: 'test', command: 'npm run test', ok: false, summary: '1 failing' }]
    }
  ]
  const text = chatToText(items, new Date('2026-12-16T00:00:00Z'))

  it('keeps every kind of item in order, including checks (WO-017)', () => {
    const order = [
      '## You',
      '## Agent',
      '## Tool: run_command [ok]',
      '## Tool: run_command [running]',
      '## Notice (error)',
      '## Approval requested',
      '## Checks (round 1)'
    ]
    let at = -1
    for (const h of order) {
      const n = text.indexOf(h, at + 1)
      expect(n).toBeGreaterThan(at)
      at = n
    }
    expect(text).toContain('2026-12-16T00:00:00.000Z')
    expect(text).toContain('Decision: deny')
    expect(text).toContain('FAIL test: npm run test')
    expect(text).toContain('1 failing')
  })

  it('includes the full tool output and pretty arguments', () => {
    expect(text).toContain('"command": "node hello.js"')
    expect(text).toContain('exit 0')
    expect(text).toContain('not json')
  })

  it('uses a longer fence when the output contains backticks', () => {
    expect(text).toContain('````\nhi\n```inner```\nexit 0\n````')
  })
})

function fakeBuffer(rows: { t: string; wrapped?: boolean }[]): BufferLike {
  return {
    length: rows.length,
    getLine: (y) => {
      const r = rows[y]
      // like xterm: only empty padding cells are trimmed, a typed space is kept
      return r ? { isWrapped: !!r.wrapped, translateToString: () => r.t } : undefined
    }
  }
}

describe('bufferToText', () => {
  it('joins wrapped rows and drops trailing blank rows', () => {
    const t = bufferToText(
      fakeBuffer([
        { t: 'PS> node a.js' },
        { t: 'a very long line that ' },
        { t: 'continues here', wrapped: true },
        { t: 'done' },
        { t: '' },
        { t: '' }
      ])
    )
    expect(t).toBe('PS> node a.js\na very long line that continues here\ndone\n')
  })

  it('returns an empty string for an empty buffer', () => {
    expect(bufferToText(fakeBuffer([{ t: '' }]))).toBe('')
  })
})
