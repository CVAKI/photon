import { z } from 'zod';

export interface ToolContext { sessionId: string; workspace: string; requestApproval(action: string, reason: string): Promise<boolean> }
export interface Tool<A extends z.ZodTypeAny = z.ZodTypeAny> {
  name: string; description: string; schema: A;
  risk(args: z.infer<A>): 'safe' | 'approval' | 'blocked';
  run(args: z.infer<A>, ctx: ToolContext): Promise<string>;
}

export const toolNames = [
  'run_command', 'read_terminal', 'send_keys', 'stop_job',
  'read_file', 'write_file', 'edit_file', 'list_dir', 'search_files', 'delete_file',
  'load_skill', 'create_skill',
  'web_search', 'fetch_url',
  'find_tool', 'install_tool',
  'memory_search', 'memory_save',
] as const;

export const runCommand = {
  name: 'run_command',
  description: 'Run a command in the visible agent terminal (PowerShell). Returns output and exit code.',
  schema: z.object({ command: z.string().min(1), cwd: z.string().optional(), timeoutSec: z.number().int().min(1).max(1800).default(120), background: z.boolean().default(false) }),
} as const;
