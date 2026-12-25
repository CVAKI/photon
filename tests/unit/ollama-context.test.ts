import { expect, it } from 'vitest'
import { contextSize } from '../../src/main/gateway/adapters/ollama'

it('gives Ollama room for the whole prompt', () => {
  expect(contextSize(2_000)).toBe(16_384)
  expect(contextSize(60_000)).toBe(32_768)
})
