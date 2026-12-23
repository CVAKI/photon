import { describe, expect, it } from 'vitest'
import { createMemoryHooks } from '../../src/main/memory/hooks'
import { MemoryService } from '../../src/main/memory/memory-service'

function setup(reply: string | Error) {
  const memory = new MemoryService(':memory:')
  memory.setSettings({ enabled: true, autoExtract: true })
  const hooks = createMemoryHooks(
    memory,
    async function* () {
      if (reply instanceof Error) throw reply
      yield { type: 'text', text: reply }
    } as never,
    async () => [],
    () => ''
  )
  return { memory, hooks }
}

describe('memory learning notices', () => {
  it('retries once when the model sends an empty reply', async () => {
    const memory = new MemoryService(':memory:')
    memory.setSettings({ enabled: true, autoExtract: true })
    let calls = 0
    const hooks = createMemoryHooks(
      memory,
      async function* () {
        calls++
        yield {
          type: 'text',
          text: calls === 1 ? '' : '[{"kind":"fact","content":"The user deploys to Railway."}]'
        }
      } as never,
      async () => [],
      () => ''
    )
    expect(await hooks.learn!('s', 'I deploy to Railway', 'ok')).toContain('Memory learned')
    expect(calls).toBe(2)
  })
  it('says what was learned and saves it', async () => {
    const { memory, hooks } = setup(
      '[{"kind":"preference","content":"The user deploys to Railway."}]'
    )
    const line = await hooks.learn!('s', 'I deploy to Railway', 'ok')
    expect(line).toContain('Memory learned')
    expect(memory.list().length).toBe(1)
  })
  it('says when there is nothing to remember', async () => {
    const { hooks } = setup('[]')
    expect(await hooks.learn!('s', 'hi', 'hello')).toContain('nothing new')
  })
  it('says when the reply cannot be read', async () => {
    const { hooks } = setup('Sure, here is some advice')
    expect(await hooks.learn!('s', 'hi', 'hello')).toContain('could not be read')
  })
  it('says when the request fails', async () => {
    const { hooks } = setup(new Error('boom'))
    expect(await hooks.learn!('s', 'hi', 'hello')).toContain('could not learn')
  })
  it('stays silent when learning is off', async () => {
    const { memory, hooks } = setup('[]')
    memory.setSettings({ enabled: true, autoExtract: false })
    expect(await hooks.learn!('s', 'hi', 'hello')).toBeNull()
  })

  it('stores a chat summary and brings it back in a new chat', async () => {
    const { memory, hooks } = setup('{"summary":"Goal: fix slugify. Open: accents.","memories":[]}')
    hooks.persist!('s1', { role: 'user', content: 'fix slugify' })
    expect(await hooks.learn!('s1', 'fix slugify', 'done')).toContain('chat summary updated')
    expect(memory.summaryOf('s1')).toContain('slugify')
    const next = await hooks.recall!('continue', 's2')
    expect(next?.prompt).toContain('Last chat in this workspace')
    expect(next?.prompt).toContain('Open: accents')
    expect(next?.sources).toContain('Last chat')
  })

  it('a reply cut off mid-sentence is asked for again, and the complete answer is used', async () => {
    const memory = new MemoryService(':memory:')
    memory.setSettings({ enabled: true, autoExtract: true })
    let calls = 0
    const hooks = createMemoryHooks(
      memory,
      async function* () {
        calls++
        yield {
          type: 'text',
          text:
            calls === 1
              ? '{"summary": "Goal: Generate a test plan for the tool hunter. Decisions: run the winget tests first, then the Tools panel and the fix'
              : '{"summary": "Testing the tool hunter; winget tests done.", "memories": []}'
        }
      } as never,
      async () => [],
      () => ''
    )
    hooks.persist!('s', { role: 'user', content: 'test plan' })
    const line = await hooks.learn!('s', 'test plan', 'ok')
    expect(calls).toBe(2)
    expect(line).toContain('chat summary updated')
    expect(memory.summaryOf('s')).toBe('Testing the tool hunter; winget tests done.')
  })
  it('keeps the complete part of a cut reply when the second try fails too', async () => {
    const memory = new MemoryService(':memory:')
    memory.setSettings({ enabled: true, autoExtract: true })
    const cut =
      '{"summary": "Goal: Generate a test plan. Decisions: run the winget tests first, then the Tools panel and the fix'
    const hooks = createMemoryHooks(
      memory,
      async function* () {
        yield { type: 'text', text: cut }
      } as never,
      async () => [],
      () => ''
    )
    hooks.persist!('s', { role: 'user', content: 'test plan' })
    expect(await hooks.learn!('s', 'test plan', 'ok')).toContain('chat summary updated')
    expect(memory.summaryOf('s')).toContain('Goal: Generate a test plan.')
  })
  it('an unreadable reply still leaves a short summary instead of nothing', async () => {
    const { memory, hooks } = setup('Sure, here is some advice')
    hooks.persist!('s', { role: 'user', content: 'please plan the tests' })
    await hooks.learn!('s', 'please plan the tests for the tool hunter', 'ok')
    expect(memory.summaryOf('s')).toContain('please plan the tests')
    expect(await hooks.learn!('s', 'again', 'ok')).toContain(
      'it answered: “Sure, here is some advice”'
    )
  })
})
