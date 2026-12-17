import { createServer, type IncomingHttpHeaders, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { ProviderId } from '../../src/shared/providers'

export const GOOD_KEY = 'good-key-1234567890'

export interface Recorded {
  method: string
  path: string
  headers: IncomingHttpHeaders
  body: any
}
export interface Mock {
  baseUrl: string
  requests: Recorded[]
  /** Number of response streams the client closed before we finished. */
  aborted: () => number
  close(): Promise<void>
}

const OPENAI_LIKE: ProviderId[] = ['openai', 'openrouter', 'groq', 'venice']

const MODELS: Partial<Record<ProviderId, unknown>> = {
  openai: {
    data: [
      { id: 'gpt-4o' },
      { id: 'text-embedding-3-small' },
      { id: 'whisper-1' },
      { id: 'o3-mini' },
      { id: 'gpt-4o-mini-tts' }
    ]
  },
  openrouter: {
    data: [
      {
        id: 'anthropic/claude-x',
        name: 'Claude X',
        context_length: 200000,
        architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] },
        supported_parameters: ['tools', 'max_tokens'],
        top_provider: { max_completion_tokens: 8192 }
      },
      {
        id: 'foo/no-tools',
        name: 'No Tools',
        context_length: 8000,
        architecture: { input_modalities: ['text'], output_modalities: ['text'] },
        supported_parameters: ['max_tokens']
      },
      { id: 'img/gen', architecture: { input_modalities: ['text'], output_modalities: ['image'] } }
    ]
  },
  groq: {
    data: [
      {
        id: 'llama-3.3-70b-versatile',
        active: true,
        context_window: 131072,
        max_completion_tokens: 32768
      },
      { id: 'whisper-large-v3', active: true, context_window: 448 },
      { id: 'retired-model', active: false, context_window: 8192 }
    ]
  },
  venice: {
    data: [
      {
        id: 'llama-3.2-3b',
        type: 'text',
        model_spec: {
          name: 'Llama 3.2 3B',
          availableContextTokens: 131072,
          maxCompletionTokens: 4096,
          capabilities: { supportsFunctionCalling: true, supportsVision: false }
        }
      },
      { id: 'flux-image', type: 'image', model_spec: {} }
    ]
  }
}

const sse = (obj: unknown, event?: string): string =>
  (event ? `event: ${event}\n` : '') + `data: ${JSON.stringify(obj)}\n\n`

function openaiChunks(scenario: string): string[] {
  const c = (delta: object, finish: string | null = null): string =>
    sse({ id: 'c1', choices: [{ index: 0, delta, finish_reason: finish }] })
  const usage = sse({
    id: 'c1',
    choices: [],
    usage: { prompt_tokens: 12, completion_tokens: 5, total_tokens: 17 }
  })
  if (scenario === 'tool') {
    return [
      c({
        role: 'assistant',
        content: null,
        tool_calls: [
          {
            index: 0,
            id: 'call_1',
            type: 'function',
            function: { name: 'read_file', arguments: '' }
          }
        ]
      }),
      c({ tool_calls: [{ index: 0, function: { arguments: '{"pa' } }] }),
      c({ tool_calls: [{ index: 0, function: { arguments: 'th":"a.' } }] }),
      c({ tool_calls: [{ index: 0, function: { arguments: 'txt"}' } }] }),
      c({}, 'tool_calls'),
      usage,
      'data: [DONE]\n\n'
    ]
  }
  if (scenario === 'tools2') {
    return [
      c({
        tool_calls: [
          {
            index: 0,
            id: 'call_a',
            type: 'function',
            function: { name: 'list_files', arguments: '{}' }
          }
        ]
      }),
      c({
        tool_calls: [
          {
            index: 1,
            id: 'call_b',
            type: 'function',
            function: { name: 'read_file', arguments: '{"path":' }
          }
        ]
      }),
      c({ tool_calls: [{ index: 1, function: { arguments: '"b.txt"}' } }] }),
      c({}, 'tool_calls'),
      usage,
      'data: [DONE]\n\n'
    ]
  }
  return [
    ': keep-alive comment\n\n',
    c({ role: 'assistant', content: '' }),
    c({ content: 'Hello' }),
    c({ content: ' world' }),
    c({}, 'stop'),
    usage,
    'data: [DONE]\n\n'
  ]
}

function anthropicEvents(scenario: string): string[] {
  const start = sse(
    {
      type: 'message_start',
      message: {
        id: 'm',
        role: 'assistant',
        content: [],
        usage: { input_tokens: 12, output_tokens: 1 }
      }
    },
    'message_start'
  )
  const stop = (i: number): string =>
    sse({ type: 'content_block_stop', index: i }, 'content_block_stop')
  const end = [
    sse(
      { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 5 } },
      'message_delta'
    ),
    sse({ type: 'message_stop' }, 'message_stop')
  ]
  const text = (i: number, parts: string[]): string[] => [
    sse(
      { type: 'content_block_start', index: i, content_block: { type: 'text', text: '' } },
      'content_block_start'
    ),
    ...parts.map((t) =>
      sse(
        { type: 'content_block_delta', index: i, delta: { type: 'text_delta', text: t } },
        'content_block_delta'
      )
    ),
    stop(i)
  ]
  const tool = (i: number, id: string, name: string, json: string[]): string[] => [
    sse(
      {
        type: 'content_block_start',
        index: i,
        content_block: { type: 'tool_use', id, name, input: {} }
      },
      'content_block_start'
    ),
    ...json.map((j) =>
      sse(
        {
          type: 'content_block_delta',
          index: i,
          delta: { type: 'input_json_delta', partial_json: j }
        },
        'content_block_delta'
      )
    ),
    stop(i)
  ]
  const ping = sse({ type: 'ping' }, 'ping')
  if (scenario === 'tool')
    return [
      start,
      ping,
      ...text(0, ['Checking']),
      ...tool(1, 'toolu_1', 'read_file', ['', '{"pa', 'th":"a.', 'txt"}']),
      ...end
    ]
  if (scenario === 'tools2')
    return [
      start,
      ...tool(0, 'toolu_a', 'list_files', ['{}']),
      ...tool(1, 'toolu_b', 'read_file', ['{"path":', '"b.txt"}']),
      ...end
    ]
  return [start, ping, ...text(0, ['Hello', ' world']), ...end]
}

function ollamaLines(scenario: string): string[] {
  const done =
    JSON.stringify({
      model: 'm',
      message: { role: 'assistant', content: '' },
      done: true,
      done_reason: 'stop',
      prompt_eval_count: 12,
      eval_count: 5
    }) + '\n'
  const l = (message: object): string =>
    JSON.stringify({ model: 'm', message: { role: 'assistant', ...message }, done: false }) + '\n'
  if (scenario === 'tool')
    return [
      l({
        content: '',
        tool_calls: [{ function: { name: 'read_file', arguments: { path: 'a.txt' } } }]
      }),
      done
    ]
  if (scenario === 'tools2')
    return [
      l({
        tool_calls: [
          { function: { name: 'list_files', arguments: {} } },
          { function: { name: 'read_file', arguments: { path: 'b.txt' } } }
        ]
      }),
      done
    ]
  return [l({ content: 'Hel' }), l({ content: 'lo' }), l({ content: ' world' }), done]
}

function errorFor(
  kind: ProviderId,
  scenario: string
): { status: number; body: unknown; headers?: Record<string, string> } | null {
  const e = (message: string, type = 'error'): unknown => ({ error: { message, type } })
  if (scenario === 'rate') {
    const body =
      kind === 'anthropic'
        ? { type: 'error', error: { type: 'rate_limit_error', message: 'Rate limit reached' } }
        : e('Rate limit reached')
    return { status: 429, body, headers: { 'retry-after': '2' } }
  }
  if (scenario === 'server') {
    const body =
      kind === 'anthropic'
        ? { type: 'error', error: { type: 'api_error', message: 'Internal error' } }
        : e('Internal error')
    return { status: 500, body }
  }
  if (scenario === 'credit') {
    switch (kind) {
      case 'anthropic':
        return {
          status: 400,
          body: {
            type: 'error',
            error: {
              type: 'invalid_request_error',
              message:
                'Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.'
            }
          }
        }
      case 'openai':
        return {
          status: 429,
          body: {
            error: {
              message:
                'You exceeded your current quota, please check your plan and billing details.',
              type: 'insufficient_quota',
              code: 'insufficient_quota'
            }
          }
        }
      default:
        return { status: 402, body: e('Insufficient credits') }
    }
  }
  if (scenario === 'overloaded' && kind === 'anthropic')
    return {
      status: 529,
      body: { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }
    }
  return null
}

export async function startMock(kind: ProviderId): Promise<Mock> {
  const requests: Recorded[] = []
  let aborted = 0
  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => chunks.push(c))
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8')
      const url = new URL(req.url ?? '/', 'http://x')
      let body: any
      try {
        body = raw ? JSON.parse(raw) : undefined
      } catch {
        body = raw
      }
      requests.push({
        method: req.method ?? 'GET',
        path: url.pathname + url.search,
        headers: req.headers,
        body
      })
      const json = (status: number, obj: unknown, headers: Record<string, string> = {}): void => {
        res.writeHead(status, { 'content-type': 'application/json', ...headers })
        res.end(JSON.stringify(obj))
      }

      // ---- auth
      const bad401 = (): void =>
        json(
          401,
          kind === 'anthropic'
            ? {
                type: 'error',
                error: { type: 'authentication_error', message: 'invalid x-api-key' }
              }
            : { error: { message: 'Invalid API key', type: 'invalid_request_error' } }
        )
      if (OPENAI_LIKE.includes(kind) && req.headers['authorization'] !== `Bearer ${GOOD_KEY}`) {
        if (!(kind === 'openrouter' && url.pathname.endsWith('/models'))) return bad401() // OpenRouter's list is public
      }
      if (
        kind === 'anthropic' &&
        (req.headers['x-api-key'] !== GOOD_KEY || !req.headers['anthropic-version'])
      )
        return bad401()

      const scenario = String(body?.model ?? '').replace(/^.*?scenario-/, '') || 'text'

      // ---- model lists / key checks
      if (req.method === 'GET') {
        if (kind === 'openrouter' && url.pathname.endsWith('/key'))
          return json(200, { data: { label: 'sk-or-v1-abc...xyz', limit: null } })
        if (url.pathname.endsWith('/models') && MODELS[kind]) return json(200, MODELS[kind])
        if (kind === 'anthropic' && url.pathname.endsWith('/models')) {
          const after = url.searchParams.get('after_id')
          const model = (id: string, vision: boolean): object => ({
            type: 'model',
            id,
            display_name: id.toUpperCase(),
            max_input_tokens: 200000,
            max_tokens: 64000,
            capabilities: { image_input: { supported: vision } }
          })
          return after
            ? json(200, { data: [model('claude-b', false)], has_more: false, last_id: 'claude-b' })
            : json(200, { data: [model('claude-a', true)], has_more: true, last_id: 'claude-a' })
        }
        if (kind === 'ollama' && url.pathname === '/api/tags')
          return json(200, { models: [{ name: 'llama3.1:8b' }, { name: 'llava:7b' }] })
      }
      if (kind === 'ollama' && url.pathname === '/api/show') {
        return body?.model === 'llava:7b'
          ? json(200, {
              capabilities: ['completion', 'vision'],
              model_info: { 'llama.context_length': 4096 }
            })
          : json(200, {
              capabilities: ['completion', 'tools'],
              model_info: { 'general.architecture': 'llama', 'llama.context_length': 131072 }
            })
      }

      // ---- chat
      const isChat =
        url.pathname.endsWith('/chat/completions') ||
        url.pathname.endsWith('/messages') ||
        url.pathname === '/api/chat'
      if (req.method === 'POST' && isChat) {
        const err = errorFor(kind, scenario)
        if (err) return json(err.status, err.body, err.headers)
        const parts = OPENAI_LIKE.includes(kind)
          ? openaiChunks(scenario)
          : kind === 'anthropic'
            ? anthropicEvents(scenario)
            : ollamaLines(scenario)
        res.writeHead(200, {
          'content-type': kind === 'ollama' ? 'application/x-ndjson' : 'text/event-stream'
        })
        res.on('close', () => {
          if (!res.writableEnded) aborted++
        })
        if (scenario === 'slow') {
          res.write(parts.slice(0, kind === 'anthropic' ? 4 : 3).join(''))
          const t = setInterval(() => res.write(': tick\n\n'), 20)
          res.on('close', () => clearInterval(t))
          return
        }
        // write in awkward pieces so chunk boundaries land inside lines
        const all = parts.join('')
        let i = 0
        const tick = (): void => {
          if (res.destroyed) return
          if (i >= all.length) return void res.end()
          res.write(all.slice(i, i + 37))
          i += 37
          setTimeout(tick, 1)
        }
        return tick()
      }
      json(404, { error: { message: 'not found: ' + url.pathname } })
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return {
    baseUrl: kind === 'ollama' ? origin : `${origin}/v1`,
    requests,
    aborted: () => aborted,
    close: () => new Promise<void>((r) => (server.closeAllConnections(), server.close(() => r())))
  }
}
