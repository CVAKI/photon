import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readdir, stat } from 'node:fs/promises'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, parse, resolve } from 'node:path'
import type { CheckpointList, RestorePlan } from '@shared/checkpoint'

const SKIP = ['.git', 'node_modules', 'dist', 'out', 'build', '.venv', '__pycache__']
const BIG = 5 * 1024 * 1024
/** Once older than this, or once there are more than this many, all history before the newest one is cleared at once. */
const MAX_AGE_MS = 30 * 86_400_000
const MAX_COUNT = 300

/**
 * Snapshots of the workspace in a git repo of our own, kept outside the folder,
 * so the user's own .git is never read or written. Ignored files are not saved.
 */
export class CheckpointService {
  private queue: Promise<unknown> = Promise.resolve()

  constructor(
    private store: string,
    private workspace: () => string,
    private now: () => number = Date.now
  ) {}

  /** Saves the files as they are now, if anything changed. Never throws. */
  save(label: string): Promise<void> {
    return this.serial(() => this.commit(label)).catch((e: unknown) => {
      console.warn('checkpoint:', e instanceof Error ? e.message : e)
    })
  }

  list(): Promise<CheckpointList> {
    return this.serial(async () => {
      try {
        const git = await this.open()
        const log = await git(['log', '-n', '100', '--format=%H%x09%ct%x09%s']).catch(() => '')
        const items = log
          .split('\n')
          .filter(Boolean)
          .map((line) => {
            const [id = '', time = '0', ...label] = line.split('\t')
            return { id, time: Number(time) * 1000, label: label.join(' ') }
          })
        return { items }
      } catch (e) {
        return { items: [], problem: e instanceof Error ? e.message : String(e) }
      }
    })
  }

  plan(id: string): Promise<RestorePlan> {
    return this.serial(async () => {
      await this.commit('Before restore')
      return this.diff(await this.open(), id)
    })
  }

  /** The state before the restore is saved first, so a restore can be undone too. */
  restore(id: string): Promise<RestorePlan> {
    return this.serial(async () => {
      await this.commit('Before restore')
      const git = await this.open()
      const plan = await this.diff(git, id)
      // removals first: a removed file may sit where a folder has to come back
      for (const f of plan.removed) await git(['rm', '-f', '-q', '--', f])
      const back = [...plan.changed, ...plan.returned]
      for (let i = 0; i < back.length; i += 50)
        await git(['checkout', id, '--', ...back.slice(i, i + 50)])
      return plan
    })
  }

  private async diff(git: Git, id: string): Promise<RestorePlan> {
    if (!/^[0-9a-f]{40}$/.test(id)) throw new Error('Unknown checkpoint.')
    const out = await git(['diff', '--name-status', '--no-renames', '-z', id, 'HEAD'])
    const parts = out.split('\0')
    const plan: RestorePlan = { changed: [], returned: [], removed: [] }
    for (let i = 0; i + 1 < parts.length; i += 2) {
      const [kind, file] = [parts[i], parts[i + 1] as string]
      if (kind === 'A') plan.removed.push(file)
      else if (kind === 'D') plan.returned.push(file)
      else plan.changed.push(file)
    }
    return plan
  }

  private async commit(label: string): Promise<void> {
    const git = await this.open()
    await git(['add', '-A'])
    const clean = await git(['diff', '--cached', '--quiet']).then(
      () => true,
      () => false
    )
    const first = await git(['rev-parse', '--verify', '-q', 'HEAD']).then(
      () => false,
      () => true
    )
    if (clean && !first) return
    const title = label.replace(/\s+/g, ' ').slice(0, 120)
    await git(['commit', '-q', '--allow-empty', '--no-verify', '-m', title])
    await this.prune(git)
  }

  /**
   * Keeps the newest checkpoint's state always, but when there are too many or the oldest is
   * too old, every earlier one is cleared together (not thinned one at a time): the tree now
   * becomes a single new root commit, and the old history is discarded and garbage-collected.
   */
  private async prune(git: Git): Promise<void> {
    const count = Number((await git(['rev-list', '--count', 'HEAD'])).trim() || '0')
    const oldest = Number(
      (await git(['log', '--max-parents=0', '--format=%ct', '-n', '1'])).trim() || '0'
    )
    const tooOld = oldest > 0 && this.now() - oldest * 1000 > MAX_AGE_MS
    if (count <= MAX_COUNT && !tooOld) return
    const branch = (await git(['symbolic-ref', '--short', 'HEAD'])).trim()
    const tree = (await git(['rev-parse', 'HEAD^{tree}'])).trim()
    const root = (
      await git(['commit-tree', tree, '-m', 'Checkpoints cleared: kept only the latest state'])
    ).trim()
    await git(['update-ref', `refs/heads/${branch}`, root])
    await git(['reflog', 'expire', '--expire=now', '--all'])
    await git(['gc', '--prune=now', '--quiet'])
  }

  private async open(): Promise<Git> {
    const tree = resolve(this.workspace())
    if (tree === parse(tree).root || tree === resolve(homedir()))
      throw new Error(
        'Checkpoints are off for a whole drive or home folder. Pick a project folder.'
      )
    const dir = join(this.store, createHash('sha1').update(tree).digest('hex').slice(0, 16))
    const git: Git = (args) =>
      new Promise((ok, fail) => {
        execFile(
          'git',
          [
            `--git-dir=${dir}`,
            `--work-tree=${tree}`,
            ...['-c', 'user.name=Photon', '-c', 'user.email=photon@localhost'],
            ...['-c', 'core.autocrlf=false', '-c', 'core.longpaths=true'],
            ...['-c', 'commit.gpgsign=false', '-c', 'core.quotepath=false'],
            ...args
          ],
          { cwd: tree, maxBuffer: 32 * 1024 * 1024, windowsHide: true, timeout: 60_000 },
          (err, stdout) => {
            if (!err) return ok(stdout)
            const missing = (err as NodeJS.ErrnoException).code === 'ENOENT'
            fail(missing ? new Error('Checkpoints need Git. Install it from git-scm.com.') : err)
          }
        )
      })
    if (!existsSync(join(dir, 'HEAD'))) {
      mkdirSync(dir, { recursive: true })
      await git(['init', '-q'])
    }
    mkdirSync(join(dir, 'info'), { recursive: true })
    const skip = [...SKIP.map((n) => `${n}/`), '.git', ...(await bigFiles(tree))]
    writeFileSync(join(dir, 'info', 'exclude'), skip.join('\n') + '\n')
    return git
  }

  private serial<T>(job: () => Promise<T>): Promise<T> {
    const next = this.queue.then(job, job)
    this.queue = next.catch(() => undefined)
    return next
  }
}

type Git = (args: string[]) => Promise<string>

/** Large files are left out, so a checkpoint stays quick. Async, so the window keeps responding. */
async function bigFiles(
  root: string,
  rel = '',
  found: string[] = [],
  seen = { n: 0 }
): Promise<string[]> {
  const entries = await readdir(join(root, rel), { withFileTypes: true }).catch(() => [])
  for (const e of entries) {
    if (seen.n++ > 20_000) break
    const path = rel ? `${rel}/${e.name}` : e.name
    if (e.isDirectory()) {
      if (!SKIP.includes(e.name)) await bigFiles(root, path, found, seen)
    } else if (e.isFile()) {
      const info = await stat(join(root, path)).catch(() => null)
      // escape the characters that mean something in an ignore file
      if (info && info.size > BIG) found.push('/' + path.replace(/[\\*?[\]!#]/g, '\\$&'))
    }
  }
  return found
}
