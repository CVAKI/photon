export interface SseEvent {
  event?: string
  data: string
}

async function* readText(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader()
  const dec = new TextDecoder()
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      yield dec.decode(value, { stream: true })
    }
    const rest = dec.decode()
    if (rest) yield rest
  } finally {
    // Stops the download when the consumer stops early (abort, error, "done").
    await reader.cancel().catch(() => {})
  }
}

/** Server-sent events: `event:` + `data:` lines, a blank line ends an event, `:` lines are comments. */
export async function* sseEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<SseEvent> {
  let buf = ''
  let event: string | undefined
  let data: string[] = []
  const dispatch = (): SseEvent | null => {
    if (!data.length) {
      event = undefined
      return null
    }
    const ev: SseEvent = { event, data: data.join('\n') }
    event = undefined
    data = []
    return ev
  }
  for await (const text of readText(body)) {
    buf += text
    let m: RegExpExecArray | null
    while ((m = /\r\n|\n|\r/.exec(buf))) {
      const line = buf.slice(0, m.index)
      buf = buf.slice(m.index + m[0].length)
      if (line === '') {
        const ev = dispatch()
        if (ev) yield ev
      } else if (line.startsWith(':')) {
        continue
      } else {
        const i = line.indexOf(':')
        const field = i === -1 ? line : line.slice(0, i)
        let value = i === -1 ? '' : line.slice(i + 1)
        if (value.startsWith(' ')) value = value.slice(1)
        if (field === 'event') event = value
        else if (field === 'data') data.push(value)
      }
    }
  }
  if (buf.trim()) data.push(buf.replace(/^data: ?/, ''))
  const last = dispatch()
  if (last) yield last
}

/** Newline-delimited JSON (Ollama): one JSON document per line. */
export async function* ndjsonLines(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  let buf = ''
  for await (const text of readText(body)) {
    buf += text
    let i: number
    while ((i = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, i).trim()
      buf = buf.slice(i + 1)
      if (line) yield line
    }
  }
  if (buf.trim()) yield buf.trim()
}
