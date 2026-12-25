import { existsSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { readFile, realpath } from 'node:fs/promises'
import { basename, extname, isAbsolute, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg'
}

/** The workspace file a model means: file: links, full paths and a leading folder name all work. */
export function previewPath(target: string, root: string): string {
  let path = target.startsWith('file:') ? fileURLToPath(target) : target
  if (isAbsolute(path) && !relative(root, path).startsWith('..')) path = relative(root, path)
  const parts = path
    .replace(/\\/g, '/')
    .split('/')
    .filter((p) => p && p !== '.')
  if (parts[0] === basename(root) && !existsSync(join(root, ...parts))) parts.shift()
  if (parts.includes('..') || !existsSync(join(root, ...parts)))
    throw new Error(`No such file in the workspace: ${target}. Give a path such as page.html.`)
  return parts.map(encodeURIComponent).join('/')
}

/** Read-only, loopback-only server for one folder. Dot files such as .env are never served. */
export class PreviewServer {
  private server?: Server
  private root = ''
  origin = ''

  async start(root: string): Promise<string> {
    if (this.server && root === this.root) return this.origin
    this.stop()
    this.root = root
    const base = await realpath(root)
    const server = createServer((req, res) => {
      void (async () => {
        // a page on another host name pointing here must not read the workspace
        if (`http://${req.headers.host}` !== this.origin) throw new Error('host')
        const path = decodeURIComponent(new URL(req.url ?? '/', this.origin).pathname)
        if (req.method !== 'GET' || path.split('/').some((p) => p.startsWith('.')))
          throw new Error('no')
        const file = await realpath(join(base, path.endsWith('/') ? `${path}index.html` : path))
        if (!file.startsWith(base + sep)) throw new Error('outside')
        res.writeHead(200, { 'content-type': TYPES[extname(file).toLowerCase()] ?? 'text/plain' })
        res.end(await readFile(file))
      })().catch(() => res.writeHead(404).end('Not found'))
    })
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    this.server = server
    this.origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`
    return this.origin
  }

  stop(): void {
    this.server?.closeAllConnections()
    this.server?.close()
    this.server = undefined
    this.origin = ''
  }
}
