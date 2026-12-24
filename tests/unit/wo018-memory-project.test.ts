import { describe, expect, it } from 'vitest'
import { MemoryService } from '../../src/main/memory/memory-service'

describe('memory stays in its project', () => {
  it('shows a note only in its folder, and preferences and typed notes everywhere', async () => {
    const m = new MemoryService(':memory:')
    m.persist('a', { role: 'user', content: 'hi' }, 'C:\\old')
    m.persist('b', { role: 'user', content: 'hi' }, 'C:\\new')
    await m.add('decision', 'cart has coupons', 'a')
    await m.add('preference', 'cart replies short', 'a')
    await m.add('note', 'cart typed by hand')
    const seen = async (dir: string): Promise<string[]> =>
      (await m.search('cart', 5, dir)).map((x) => x.content).sort()
    expect(await seen('c:\\OLD')).toHaveLength(3)
    expect(await seen('C:\\new')).toEqual(['cart replies short', 'cart typed by hand'])
    // the same fact can be learned again in another project
    expect(await m.add('decision', 'cart has coupons', 'b')).not.toBeNull()
    await m.add('preference', "keep check('cart') in test.js", 'a')
    expect(await seen('C:\\new')).not.toContain("keep check('cart') in test.js")
    m.close()
  })
})
