// One IPC subscription for all terminals. Output that arrives before its view has mounted is
// buffered, so nothing printed right after create() is lost.
type Handler = (data: string) => void

const handlers = new Map<string, Handler>()
const pending = new Map<string, string[]>()
const exitHandlers = new Set<(id: string, code: number) => void>()
let started = false

function start(): void {
  if (started) return
  const term = window.photon?.term
  if (!term) return
  started = true
  term.onData((id, data) => {
    const h = handlers.get(id)
    if (h) h(data)
    else pending.set(id, [...(pending.get(id) ?? []), data])
  })
  term.onExit((id, code) => exitHandlers.forEach((h) => h(id, code)))
}

export function subscribeData(id: string, h: Handler): () => void {
  start()
  handlers.set(id, h)
  const early = pending.get(id)
  if (early) {
    pending.delete(id)
    early.forEach(h)
  }
  return () => {
    if (handlers.get(id) === h) handlers.delete(id)
  }
}

export function onTerminalExit(h: (id: string, code: number) => void): () => void {
  start()
  exitHandlers.add(h)
  return () => exitHandlers.delete(h)
}
