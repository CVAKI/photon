import { join, resolve, sep } from 'node:path'
import type { ToolSource } from '@shared/tools'

export interface InstallRequest {
  source: ToolSource
  name: string
  version?: string
  /** GitHub only: branch or tag. */
  ref?: string
  /** npm only: let the package's own install scripts run. Off unless the user is told. */
  runScripts?: boolean
  /** winget only: install for all users (may need administrator). */
  systemWide?: boolean
}

const NAME: Record<ToolSource, RegExp> = {
  npm: /^(@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/,
  pypi: /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/,
  winget: /^[A-Za-z0-9][A-Za-z0-9._+-]{1,99}$/,
  github: /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9._-]{1,100}$/
}
const VERSION: Record<ToolSource, RegExp> = {
  npm: /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/,
  pypi: /^[0-9A-Za-z.!+_-]{1,60}$/,
  winget: /^[0-9A-Za-z.+_-]{1,60}$/,
  github: /^[A-Za-z0-9._/-]{1,100}$/
}

/** Names and versions end up in a command line, so only plain package-name characters get through. */
export function validateRequest(r: InstallRequest): string | null {
  if (!NAME[r.source].test(r.name) || r.name.length > 214 || r.name.includes('..'))
    return `"${r.name.slice(0, 80)}" is not a valid ${r.source} name.`
  if (r.version !== undefined && !VERSION[r.source].test(r.version))
    return `"${r.version.slice(0, 40)}" is not a valid version.`
  if (
    r.ref !== undefined &&
    (r.source !== 'github' || !VERSION.github.test(r.ref) || r.ref.startsWith('-'))
  )
    return 'ref is only for GitHub and must be a plain branch or tag name.'
  return null
}

/** One PowerShell single-quoted string. */
export const ps = (s: string): string => `'${s.replace(/'/g, "''")}'`

const safe = (s: string): string => s.replace(/^@/, '').replace(/[\\/]/g, '__')

export function toolDir(toolsDir: string, source: ToolSource, name: string): string {
  if (source === 'winget') return ''
  const kind = source === 'github' ? 'git' : source === 'pypi' ? 'pip' : 'npm'
  return join(toolsDir, kind, safe(name))
}

/** True only for a folder inside the tools folder (never the folder itself). */
export function insideTools(toolsDir: string, dir: string): boolean {
  const root = resolve(toolsDir) + sep
  const d = resolve(dir)
  return d.startsWith(root) && d.length > root.length
}

export const venvPython = (dir: string): string =>
  process.platform === 'win32' ? join(dir, 'Scripts', 'python.exe') : join(dir, 'bin', 'python')

export function installCommands(r: InstallRequest, version: string, toolsDir: string): string[] {
  const dir = toolDir(toolsDir, r.source, r.name)
  switch (r.source) {
    case 'npm':
      return [
        `New-Item -ItemType Directory -Force -Path ${ps(dir)} | Out-Null; ` +
          `npm install --prefix ${ps(dir)} ${r.runScripts ? '' : '--ignore-scripts '}--no-audit --no-fund ${ps(`${r.name}@${version}`)}`
      ]
    case 'pypi':
      return [
        `python -m venv ${ps(dir)}`,
        `& ${ps(venvPython(dir))} -m pip install --disable-pip-version-check ${ps(`${r.name}==${version}`)}`
      ]
    case 'winget':
      return [
        `winget install --id ${ps(r.name)} --exact ${version && version !== 'latest' ? `--version ${ps(version)} ` : ''}` +
          `--scope ${r.systemWide ? 'machine' : 'user'} --silent --accept-package-agreements --accept-source-agreements --disable-interactivity`
      ]
    case 'github':
      return [
        `git clone --depth 1 ${r.ref ? `--branch ${ps(r.ref)} ` : ''}${ps(`https://github.com/${r.name}.git`)} ${ps(dir)}`
      ]
  }
}

export const npmBin = (dir: string, bin: string): string =>
  join(dir, 'node_modules', '.bin', process.platform === 'win32' ? `${bin}.cmd` : bin)

export function uninstallCommand(source: ToolSource, name: string): string | null {
  return source === 'winget'
    ? `winget uninstall --id ${ps(name)} --exact --silent --accept-source-agreements --disable-interactivity`
    : null
}
