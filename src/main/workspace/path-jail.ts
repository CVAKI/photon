import { lstatSync, realpathSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, parse, relative, resolve, sep } from 'node:path'

export class JailError extends Error {}

const RESERVED = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$)(\..*)?$/i

/** True when `child` is `root` or lies under it. Windows paths compare without letter case. */
export function isInside(root: string, child: string): boolean {
  const fold = (p: string): string => (process.platform === 'win32' ? p.toLowerCase() : p)
  const rel = relative(fold(root), fold(child))
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))
}

/**
 * The real location of a path that may not exist yet: the deepest existing part is resolved through
 * symlinks, junctions and 8.3 short names, and the missing rest is put back on.
 */
export function realLocation(path: string): string {
  const missing: string[] = []
  let current = path
  for (;;) {
    try {
      return join(realpathSync.native(current), ...missing)
    } catch (e) {
      let exists = true
      try {
        lstatSync(current)
      } catch {
        exists = false
      }
      // it is there but cannot be resolved: a dangling or looping link
      if (exists) throw new JailError(`Cannot resolve "${current}" (broken link?).`, { cause: e })
      const parent = dirname(current)
      if (parent === current) return path
      missing.unshift(basename(current))
      current = parent
    }
  }
}

/** Turns a path from the model into a real absolute path inside one of the roots, or throws. */
export function resolveInside(
  roots: string[],
  input: string,
  base: string = roots[0] ?? ''
): string {
  if (!input.trim() || input.includes('\0')) throw new JailError('The path is empty or invalid.')
  if (/^[\\/]{2}/.test(input)) throw new JailError('Network and device paths are not allowed.')

  const full = resolve(base, input)
  for (const part of full.slice(parse(full).root.length).split(sep)) {
    if (!part) continue
    if (part.includes(':')) throw new JailError(`":" is not allowed in a file name: "${part}".`)
    if (RESERVED.test(part)) throw new JailError(`"${part}" is a reserved Windows name.`)
    if (/[. ]$/.test(part)) throw new JailError(`A name cannot end with a dot or space: "${part}".`)
  }

  const real = realLocation(full)
  if (!roots.some((r) => isInside(realLocation(resolve(r)), real))) {
    throw new JailError(
      `"${input}" is outside the allowed folders (${roots.join(', ')}). ` +
        'Do not use a different path instead. Tell the user it was refused; they can add a folder under Settings.'
    )
  }
  return real
}
