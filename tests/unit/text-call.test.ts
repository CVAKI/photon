import { expect, it } from 'vitest'
import { textToolCall } from '../../src/main/agent/text-call'

const offered = ['list_symbols']
const call = '{"name": "list_symbols", "arguments": {"path": "a.ts"}}'

it('reads a reply that is only a tool call', () => {
  expect(textToolCall(call, offered)).toEqual({ name: 'list_symbols', args: { path: 'a.ts' } })
  expect(textToolCall('```json\n' + call + '\n```', offered)?.name).toBe('list_symbols')
})

it('leaves ordinary answers and unknown tools alone', () => {
  expect(textToolCall(`Call it like this: ${call}`, offered)).toBeNull()
  expect(textToolCall(call, ['read_file'])).toBeNull()
  expect(textToolCall('{"name": "list_symbols", "version": "1"}', offered)).toBeNull()
})
