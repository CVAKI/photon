/** Turns text into a vector, or null when no embedding model is available. */
export type Embedder = (text: string) => Promise<Float32Array | null>

/** A local Ollama embedding model. After a failure it is left alone for a minute. */
export function ollamaEmbedder(
  model = 'nomic-embed-text',
  url = 'http://localhost:11434',
  fetcher: typeof fetch = fetch
): Embedder {
  let skipUntil = 0
  return async (text) => {
    if (Date.now() < skipUntil) return null
    try {
      const res = await fetcher(`${url}/api/embed`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model, input: text.slice(0, 4000) }),
        signal: AbortSignal.timeout(5000)
      })
      const data = (await res.json()) as { embeddings?: number[][] }
      const v = data.embeddings?.[0]
      if (res.ok && v?.length) return Float32Array.from(v)
    } catch {
      // Ollama is not running
    }
    skipUntil = Date.now() + 60_000
    return null
  }
}
