import { describe, expect, it } from 'vitest'
import { greeting } from '../../src/renderer/branding'
import {
  groupTools,
  preview,
  rowLabel,
  summarize,
  type ToolItem
} from '../../src/renderer/toolSummary'
import type { ChatItem } from '../../src/renderer/store/chat'

const tool = (id: string, name: string, args = '{}'): ToolItem => ({
  kind: 'tool',
  id,
  name,
  args,
  status: 'ok'
})

describe('chat ui helpers', () => {
  it('greets by the hour', () => {
    expect(greeting(new Date(2026, 0, 1, 8))).toBe('Good morning')
    expect(greeting(new Date(2026, 0, 1, 14))).toBe('Good afternoon')
    expect(greeting(new Date(2026, 0, 1, 19))).toBe('Good evening')
    expect(greeting(new Date(2026, 0, 1, 2))).toBe('Good evening')
  })

  it('summarizes a group of tool calls', () => {
    const names = ['run_command', 'read_file', 'read_file', 'run_command', 'read_file']
    expect(summarize(names.map((name) => ({ name })))).toBe('Ran 2 commands, read 3 files')
    expect(summarize([{ name: 'edit_file' }])).toBe('Edited a file')
    expect(summarize([{ name: 'send_keys' }, { name: 'send_keys' }])).toBe('Used send_keys ×2')
    expect(rowLabel('write_file')).toBe('Wrote a file')
  })

  it('shows the useful part of the arguments', () => {
    expect(preview('{"command":"node test.js","cwd":"C:\\\\x"}')).toBe('node test.js')
    expect(preview('{"path":"calc/add.js"}')).toBe('calc/add.js')
    expect(preview('not json')).toBe('')
    expect(preview('{"path":"' + 'a/'.repeat(60) + '"}').startsWith('…')).toBe(true)
  })

  it('puts consecutive tool calls in one group', () => {
    const items: ChatItem[] = [
      { kind: 'user', id: 'u', text: 'hi' },
      tool('1', 'list_dir'),
      tool('2', 'read_file'),
      { kind: 'assistant', id: 'a', text: 'ok', streaming: false },
      tool('3', 'run_command')
    ]
    const blocks = groupTools(items)
    expect(blocks).toHaveLength(4)
    expect(Array.isArray(blocks[1]) && blocks[1].length).toBe(2)
    expect(Array.isArray(blocks[3]) && blocks[3].length).toBe(1)
  })
})
