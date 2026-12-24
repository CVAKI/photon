import { describe, expect, it } from 'vitest'
import { redact } from '../../src/main/memory/memory-service'

describe('secrets are removed before anything is stored or logged', () => {
  const samples = [
    'sk-or-v1-0123456789abcdef0123456789abcdef',
    'sk-ant-api03-ABCDEFGHIJKLMNOPQRSTUV',
    'gsk_0123456789abcdefABCDEF',
    'ghp_0123456789abcdefghijABCDEFGHIJ',
    'AIzaSyA-0123456789abcdefghijklmnopqrstu',
    'xai-0123456789abcdefghijABCD',
    'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.abcdefghijkl'
  ]
  for (const s of samples)
    it(`removes ${s.slice(0, 8)}…`, () => {
      const out = redact(`before ${s} after`)
      expect(out).not.toContain(s.replace('Authorization: ', ''))
      expect(out).toContain('[secret removed]')
    })
  it('leaves normal text alone', () => {
    expect(redact('Run node -v and report the version')).toBe('Run node -v and report the version')
  })
})
