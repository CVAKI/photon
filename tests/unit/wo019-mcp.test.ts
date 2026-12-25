import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { McpManager } from '../../src/main/mcp/client'

const server = resolve('tests/fixtures/mcp-server.mjs')
let open: McpManager | undefined

async function setup() {
  let saved = ''
  let here = process.cwd()
  const mcp = new McpManager(
    { read: async () => null, write: async (d) => void (saved = d) },
    {
      available: async () => true,
      encrypt: async (p) => Buffer.from(p).toString('base64'),
      decrypt: async (e) => Buffer.from(e, 'base64').toString()
    },
    () => here
  )
  open = mcp
  await mcp.load()
  await mcp.add({
    name: 'test',
    transport: 'stdio',
    command: process.execPath,
    args: [server],
    secrets: { TOKEN: 'super-secret' }
  })
  return { mcp, saved: () => saved, go: (p: string) => (here = p) }
}

afterEach(async () => open?.close())

describe('WO-019 MCP client', () => {
  it('lists and calls namespaced tools, and keeps secrets out', async () => {
    const { mcp, saved } = await setup()
    expect(mcp.defs().map((d) => d.name)).toEqual(['mcp__test__echo', 'mcp__test__crash'])
    const out = await mcp.call('mcp__test__echo', { text: 'hi' })
    expect(out.ok).toBe(true)
    expect(out.text).toContain('hi')
    expect(saved()).not.toContain('super-secret')
    await vi.waitFor(() => expect(mcp.log('test')).toContain('token is ***'))
  })

  it('restarts a crashed server and reports the error', async () => {
    const { mcp } = await setup()
    const out = await mcp.call('mcp__test__crash', {})
    expect(out.ok).toBe(false)
    expect(out.text).toContain('"test"')
    await vi.waitFor(() => expect(mcp.list()[0]?.status).toBe('ready'), { timeout: 8000 })
    expect(mcp.log('test')).toContain('Restarting (1 of 3)')
  })

  it('is off in another workspace', async () => {
    const { mcp, go } = await setup()
    go(resolve('tests'))
    await mcp.sync()
    expect(mcp.defs()).toEqual([])
    expect(mcp.list()[0]?.status).toBe('off')
  })
})
