import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { SafetyService } from '../../src/main/safety/safety-service'
import type { AgentEvent } from '../../src/shared/agent-events'

it('WO-018: review asks for an edit and returns the accepted changes', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'wo018-')), 'safety.json')
  writeFileSync(file, '{"mode":"ask-risky"}')
  const events: AgentEvent[] = []
  const safety = new SafetyService({
    settingsFile: file,
    emit: (e) => events.push(e),
    audit: { record: () => 1, finish: () => undefined } as never,
    context: () => ({ workspace: 'C:\\w', allowed: ['C:\\w'] }) as never
  })
  safety.setReviewEdits(true)
  expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ mode: 'ask-risky', maxSteps: 25, reviewEdits: true })
  const hunk = { above: '', old: ['a'], new: ['b'] }
  const gate = safety.gate('edit_file', { path: 'a.js' }, '- a\n+ b', [hunk, hunk])
  const card = events[0] as Extract<AgentEvent, { type: 'approval_request' }>
  expect(card.hunks).toHaveLength(2)
  safety.decide(card.id, 'approve', [1])
  expect(await gate).toMatchObject({ allow: true, accepted: [1] })
})
