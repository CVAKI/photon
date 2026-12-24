import type { ToolOutcome } from '@shared/agent-tools'
import type { SafetyGate } from './tools'
import type { AgentTerminal } from './agent-terminal'
import { fixPowerShellChains } from './ps-chain'

/**
 * Slash commands typed by the user. A command (/run, /bg) goes through the same safety gate and audit log as the
 * agent's own commands. The other slash tools only read the terminal, send single keys or manage jobs.
 */
export async function runUserTool(
  raw: unknown,
  terminal: Pick<AgentTerminal, 'call'>,
  safety: Pick<SafetyGate, 'gate' | 'finish'>,
  workspace: () => string
): Promise<ToolOutcome> {
  const call = raw as { tool?: unknown; command?: unknown; cwd?: unknown } | null
  if (call?.tool !== 'run_command' || typeof call.command !== 'string') return terminal.call(raw)
  // judged and run in the same folder, so a relative path means the same thing to both
  const args: Record<string, unknown> = { ...call, cwd: call.cwd || workspace() }
  delete args['tool']
  const fixed = fixPowerShellChains(call.command)
  if (fixed) args['command'] = fixed.command
  const gate = await safety.gate('run_command', args)
  if (!gate.allow) {
    // the gate's text is written for the model: say it for a person
    const why = gate.outcome.text.startsWith('Blocked:')
      ? 'Blocked: this command is never allowed. Nothing was run.'
      : 'Not approved. Nothing was run.'
    return { ok: false, text: why, refused: true }
  }
  const out = await terminal.call({ tool: 'run_command', ...args })
  safety.finish(gate, out)
  return out
}
