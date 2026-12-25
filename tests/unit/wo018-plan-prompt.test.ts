import { describe, expect, it } from 'vitest'
import { buildSystemPrompt } from '../../src/main/agent/prompt'

const prompt = (...names: string[]): string =>
  buildSystemPrompt({
    workspace: 'C:\\w',
    tools: names.map((name) => ({ name, description: name }))
  })

describe('file-writing advice', () => {
  it('is left out when there is no tool to write with (plan mode)', () => {
    expect(prompt('read_file', 'list_dir')).not.toContain('Set-Content')
  })
  it('stays for a shell without file tools', () => {
    expect(prompt('run_command')).toContain('Set-Content')
  })
})
