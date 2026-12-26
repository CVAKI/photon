import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

export interface VerifyCommand {
  name: string
  command: string
}

export interface VerifyPlan {
  /** False only when the project file turns checks off. */
  enabled: boolean
  commands: VerifyCommand[]
}

/** Checks run after file edits, capped so one round never takes too long. */
export const MAX_CHECKS = 3

const exists = async (path: string): Promise<boolean> =>
  readFile(path)
    .then(() => true)
    .catch(() => false)

const readJson = async (path: string): Promise<Record<string, unknown> | null> => {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as Record<string, unknown>
  } catch {
    return null
  }
}

const readText = async (path: string): Promise<string> => readFile(path, 'utf8').catch(() => '')

/**
 * A project can put `{ "enabled": false }` or its own `{ "commands": [...] }` in
 * photon.verify.json at the workspace root, to turn WO-017's checks off or replace them.
 */
async function override(root: string): Promise<VerifyPlan | null> {
  const data = await readJson(join(root, 'photon.verify.json'))
  if (!data) return null
  if (data['enabled'] === false) return { enabled: false, commands: [] }
  const list = Array.isArray(data['commands']) ? data['commands'] : []
  const commands = list
    .filter(
      (c): c is VerifyCommand =>
        !!c && typeof c === 'object' && typeof c.name === 'string' && typeof c.command === 'string'
    )
    .slice(0, MAX_CHECKS)
  return commands.length ? { enabled: true, commands } : null
}

/** One heuristic for one ecosystem. Keep this list small; add another function to extend it. */
type Detector = (root: string) => Promise<VerifyCommand[]>

const node: Detector = async (root) => {
  const pkg = await readJson(join(root, 'package.json'))
  if (!pkg) return []
  const scripts = (pkg['scripts'] ?? {}) as Record<string, unknown>
  const pick = (names: string[], label: string): VerifyCommand | null => {
    const found = names.find((n) => typeof scripts[n] === 'string')
    return found ? { name: label, command: `npm run ${found}` } : null
  }
  const checks = [
    pick(['test'], 'test'),
    pick(['typecheck', 'type-check'], 'typecheck'),
    pick(['lint'], 'lint'),
    pick(['build'], 'build')
  ].filter((c): c is VerifyCommand => c !== null)
  return checks
}

const python: Detector = async (root) => {
  const checks: VerifyCommand[] = []
  const req =
    (await readText(join(root, 'requirements.txt'))) +
    (await readText(join(root, 'requirements-dev.txt')))
  const pyproject = await readText(join(root, 'pyproject.toml'))
  const usesPytest =
    /pytest/i.test(req) || /pytest/i.test(pyproject) || (await exists(join(root, 'pytest.ini')))
  if (usesPytest) checks.push({ name: 'test', command: 'python -m pytest -q' })
  if (/mypy/i.test(req) || /\[tool\.mypy\]/i.test(pyproject))
    checks.push({ name: 'typecheck', command: 'python -m mypy .' })
  if (/ruff/i.test(req) || /\[tool\.ruff\]/i.test(pyproject))
    checks.push({ name: 'lint', command: 'python -m ruff check .' })
  return checks
}

const rust: Detector = async (root) =>
  (await exists(join(root, 'Cargo.toml')))
    ? [
        { name: 'test', command: 'cargo test --quiet' },
        { name: 'lint', command: 'cargo clippy --quiet -- -D warnings' }
      ]
    : []

const go: Detector = async (root) =>
  (await exists(join(root, 'go.mod')))
    ? [
        { name: 'test', command: 'go test ./...' },
        { name: 'lint', command: 'go vet ./...' }
      ]
    : []

const DETECTORS: Detector[] = [node, python, rust, go]

/** The checks for this project: a project file's own list, or the best guess from its manifests. */
export async function detectChecks(root: string): Promise<VerifyPlan> {
  const own = await override(root)
  if (own) return own
  // each ecosystem's manifest is tried in turn; the first with a hit wins
  for (const detect of DETECTORS) {
    const commands = await detect(root)
    if (commands.length) return { enabled: true, commands: commands.slice(0, MAX_CHECKS) }
  }
  return { enabled: true, commands: [] }
}

/** For projects without tests: a syntax check of each edited script, in PowerShell quoting. */
export function smokeCommands(paths: Iterable<string>): VerifyCommand[] {
  const out: VerifyCommand[] = []
  for (const path of paths) {
    const tool = /\.[cm]?js$/i.test(path)
      ? 'node --check'
      : /\.py$/i.test(path)
        ? 'python -m py_compile'
        : ''
    if (tool)
      out.push({ name: 'smoke (no tests)', command: `${tool} '${path.replace(/'/g, "''")}'` })
  }
  return out.slice(0, MAX_CHECKS)
}
