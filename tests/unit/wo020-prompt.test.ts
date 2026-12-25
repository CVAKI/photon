import { describe, expect, it } from 'vitest'
import { AgentRuntime, type RuntimeDeps } from '../../src/main/agent/runtime'
import type { ChatMessage } from '../../src/main/gateway/adapters'

describe('WO-020 cache-friendly prompt', () => {
  it('keeps the system prompt and earlier messages identical between turns', async () => {
    const sent: ChatMessage[][] = []
    let turn = 0
    const runtime = new AgentRuntime({
      stream: async function* (_chain, req) {
        sent.push(req.messages)
        yield { type: 'text', text: 'ok' }
      },
      resolveChain: async () => [{ provider: 'ollama', model: 'm' }],
      recall: async () => ({ prompt: `## Memory ${++turn}`, sources: '' }),
      tools: {
        defs: () => [],
        names: () => [],
        execute: async () => ({ ok: true, text: '' }),
        interrupt: () => {}
      },
      workspace: () => 'C:\\w',
      emit: () => {}
    } as RuntimeDeps)
    await runtime.run('one')
    await runtime.run('two')
    const [a, b] = sent as [ChatMessage[], ChatMessage[]]
    expect(b.slice(0, a.length)).toEqual(a)
    expect(a[1]?.content).toContain('## Memory 1')
  })
})
