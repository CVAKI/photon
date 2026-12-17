import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { ChatMessage } from '../../src/main/gateway/adapters'
import { compact, estimateTokens } from '../../src/main/memory/compactor'
import { parseExtraction, parseLearning } from '../../src/main/memory/extractor'
import { MemoryService, redact } from '../../src/main/memory/memory-service'
import type { Embedder } from '../../src/main/memory/embedder'

// a stand-in embedding model: words with the same meaning share a dimension
const GROUPS = [
  ['deploy', 'ship', 'release'],
  ['database', 'postgres', 'storage']
]
const fake = async (text: string) => {
  const t = text.toLowerCase()
  return Float32Array.from(GROUPS.map((g) => (g.some((w) => t.includes(w)) ? 1 : 0)))
}

async function seeded(embed: Embedder = fake) {
  const m = new MemoryService(':memory:', embed)
  for (let i = 0; i < 48; i++) await m.add('note', `filler item number${i} topic${i}`)
  await m.add('decision', 'We deploy on Friday mornings')
  await m.add('project', 'The database is Postgres')
  return m
}

describe('memory', () => {
  it('finds exact terms among 50 without embeddings', async () => {
    const m = await seeded(async () => null)
    expect((await m.search('when do we deploy?', 3))[0]?.content).toContain('Friday')
  })

  it('finds a paraphrase when embeddings work', async () => {
    const m = await seeded()
    expect((await m.search('which storage', 3))[0]?.content).toContain('Postgres')
    expect((await m.search('release day', 3))[0]?.content).toContain('Friday')
  })

  it('reads and writes nothing while off', async () => {
    const m = await seeded()
    m.setSettings({ enabled: false, autoExtract: false })
    expect(await m.search('deploy')).toEqual([])
    expect(await m.add('fact', 'something new')).toBeNull()
  })

  it('skips duplicates, edits, deletes and exports', async () => {
    const m = new MemoryService(':memory:')
    const id = (await m.add('preference', 'Use tabs'))!
    expect(await m.add('preference', 'use TABS')).toBeNull()
    await m.update(id, 'Use spaces')
    expect((await m.search('spaces'))[0]?.id).toBe(id)
    expect(m.export('md')).toContain('(preference) Use spaces')
    expect(JSON.parse(m.export('json'))).toHaveLength(1)
    m.remove(id)
    expect(await m.search('spaces')).toEqual([])
  })

  it('keeps memories between sessions and stores messages', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'photon-mem-'))
    const file = join(dir, 'memory.db')
    const a = new MemoryService(file)
    await a.add('fact', 'The app is Photon')
    a.persist('s1', { role: 'user', content: 'hi' }, 'w')
    a.persist(
      's1',
      { role: 'assistant', content: '', toolCalls: [{ id: 'c', name: 'x', args: {} }] },
      'w'
    )
    a.persist('s1', { role: 'tool', toolCallId: 'c', content: 'done' }, 'w')
    a.close()
    const b = new MemoryService(file)
    expect(b.list()).toHaveLength(1)
    b.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it('removes secrets and reads extraction replies', () => {
    expect(redact('key sk-or-v1-abcdefghijklmnop')).toBe('key [secret removed]')
    expect(
      parseExtraction('ok: [{"kind":"fact","content":"a"},{"kind":"bad","content":"b"}]')
    ).toEqual([{ kind: 'fact', content: 'a' }])
    expect(parseExtraction('nothing')).toEqual([])
    expect(
      parseExtraction('```json\n[{"kind":"preference","content":"Uses Railway"}]\n```')
    ).toEqual([{ kind: 'preference', content: 'Uses Railway' }])
  })

  it('compacts old turns and keeps the latest ten word for word', async () => {
    const history: ChatMessage[] = []
    for (let i = 0; i < 30; i++)
      history.push(
        { role: 'user', content: `question ${i} ${'x'.repeat(200)}` },
        { role: 'assistant', content: `answer ${i}` }
      )
    const out = (await compact(history, 1000, async () => 'short summary'))!
    expect(out).toHaveLength(20)
    expect(out[0]!.content).toContain('short summary')
    expect(out.slice(1)).toEqual(history.slice(41))
    expect(out[0]!.content).toContain(history[40]!.content)
    expect(estimateTokens(out)).toBeLessThan(estimateTokens(history))
  })

  it('reads the summary and memories object, or a bare list', () => {
    const both = parseLearning(
      '{"summary":"Goal: fix slugify.","memories":[{"kind":"fact","content":"Uses Windows"}]}'
    )
    expect(both?.summary).toBe('Goal: fix slugify.')
    expect(both?.memories).toHaveLength(1)
    expect(parseLearning('[]')).toEqual({ summary: '', memories: [] })
    expect(parseLearning('no json here')).toBeNull()
  })

  it('keeps a summary per chat and offers the newest other chat in the same workspace', () => {
    const m = new MemoryService(':memory:')
    const msg = (content: string): ChatMessage => ({ role: 'user', content })
    m.persist('a', msg('fix the slugify bug'), 'W1')
    m.setSummary('a', 'Goal: fix slugify. Open: accents.')
    m.persist('b', msg('hello'), 'W1')
    m.persist('c', msg('other folder'), 'W2')
    m.setSummary('c', 'Different workspace.')
    expect(m.lastSession('b', 'W1')?.summary).toContain('slugify')
    expect(m.lastSession('a', 'W1')).toBeNull()
    expect(m.lastSession('b', 'W3')).toBeNull()
    expect(m.hasMessages('b')).toBe(true)
    expect(m.hasMessages('zzz')).toBe(false)
    expect(m.recentSessions().map((s) => s.id)).toEqual(expect.arrayContaining(['a', 'c']))
    m.removeSession('a')
    expect(m.summaryOf('a')).toBe('')
  })

  it('does not offer chats while memory is off', () => {
    const m = new MemoryService(':memory:')
    m.persist('a', { role: 'user', content: 'x' }, 'W1')
    m.setSummary('a', 'notes')
    m.setSettings({ enabled: false, autoExtract: false })
    expect(m.lastSession('b', 'W1')).toBeNull()
  })
})
