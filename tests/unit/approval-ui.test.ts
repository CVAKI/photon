import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentEvent } from '../../src/shared/agent-events'

type Handler = (e: AgentEvent) => void

async function setup() {
  vi.resetModules()
  let handler: Handler = () => undefined
  const decide = vi.fn().mockResolvedValue(true)
  ;(globalThis as unknown as { window: unknown }).window = {
    photon: {
      agent: {
        onEvent: (cb: Handler) => {
          handler = cb
          return () => undefined
        },
        run: vi.fn().mockResolvedValue({ ok: true }),
        stop: vi.fn(),
        reset: vi.fn()
      },
      safety: { decide }
    }
  }
  const { useChat } = await import('../../src/renderer/store/chat')
  useChat.getState().init()
  return { useChat, emit: (e: AgentEvent) => handler(e), decide }
}

const request = {
  type: 'approval_request' as const,
  id: 'req-1',
  tool: 'run_command',
  action: 'Remove-Item old.txt',
  reason: 'Deletes files.',
  category: 'delete',
  canAlways: true
}

describe('approval cards in the chat', () => {
  beforeEach(() => vi.resetModules())

  it('shows a card for a request and sends the answer to main once', async () => {
    const { useChat, emit, decide } = await setup()
    emit({ type: 'turn_start' })
    emit(request)
    const card = useChat.getState().items.find((i) => i.kind === 'approval')!
    expect(card).toMatchObject({
      kind: 'approval',
      requestId: 'req-1',
      action: 'Remove-Item old.txt',
      canAlways: true
    })
    useChat.getState().decide(card.id, 'always')
    useChat.getState().decide(card.id, 'deny') // a second click does nothing
    expect(decide).toHaveBeenCalledTimes(1)
    expect(decide).toHaveBeenCalledWith('req-1', 'always')
    expect(useChat.getState().items.find((i) => i.kind === 'approval')).toMatchObject({
      decision: 'always'
    })
  })

  it('closes a card that main resolved (Stop), and at the end of a turn', async () => {
    const { useChat, emit } = await setup()
    emit(request)
    emit({ type: 'approval_resolved', id: 'req-1', decision: 'stopped' })
    expect(useChat.getState().items.find((i) => i.kind === 'approval')).toMatchObject({
      decision: 'stopped'
    })

    emit({ ...request, id: 'req-2' })
    emit({ type: 'turn_end', reason: 'stopped' })
    const open = useChat.getState().items.filter((i) => i.kind === 'approval' && !i.decision)
    expect(open).toHaveLength(0)
  })
})
