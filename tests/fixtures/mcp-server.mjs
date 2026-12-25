// A tiny stdio MCP server for tests: "echo" answers, "crash" exits.
/* global process, console */
import { createInterface } from 'node:readline'

const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n')
const tool = (name) => ({ name, description: name, inputSchema: { type: 'object' } })

createInterface({ input: process.stdin }).on('line', (line) => {
  const { id, method, params } = JSON.parse(line)
  if (id === undefined) return
  if (method === 'initialize')
    return send({
      id,
      result: {
        protocolVersion: params.protocolVersion,
        capabilities: { tools: {} },
        serverInfo: { name: 'test', version: '1' }
      }
    })
  if (method === 'tools/list') return send({ id, result: { tools: [tool('echo'), tool('crash')] } })
  if (method === 'tools/call') {
    if (params.name === 'crash') process.exit(1)
    console.error(`token is ${process.env.TOKEN}`)
    return send({ id, result: { content: [{ type: 'text', text: params.arguments.text }] } })
  }
  send({ id, error: { code: -32601, message: 'no such method' } })
})
