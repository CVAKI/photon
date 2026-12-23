import { describe, expect, it } from 'vitest'
import { fixPowerShellChains } from '../../src/main/agent/ps-chain'

const fix = (c: string): string | null => fixPowerShellChains(c)?.command ?? null

describe('PowerShell && and ||', () => {
  it('rewrites a && b', () => {
    expect(fix('npm install qrcode && node qr.js')).toBe(
      'npm install qrcode; if ($?) { node qr.js }'
    )
  })
  it('nests a && b && c, so a skipped step stops the rest', () => {
    expect(fix('a && b && c')).toBe('a; if ($?) { b; if ($?) { c } }')
  })
  it('rewrites a || b', () => {
    expect(fix('node a.js || echo failed')).toBe('node a.js; if (-not $?) { echo failed }')
  })
  it('keeps earlier statements in front', () => {
    expect(fix('cd sub; npm test && echo ok')).toBe('cd sub; npm test; if ($?) { echo ok }')
  })
  it('leaves quoted operators alone', () => {
    expect(fix('echo "a && b"')).toBeNull()
    expect(fix("Write-Host 'x || y'")).toBeNull()
  })
  it('leaves operators inside braces and brackets alone', () => {
    expect(fix('if ($x) { a && b }')).toBeNull()
    expect(fix('foo (a && b)')).toBeNull()
  })
  it('does not touch commands without them', () => {
    expect(fix('npm install; node qr.js')).toBeNull()
    expect(fix('a | b')).toBeNull()
  })
  it('gives up on cases it cannot translate faithfully', () => {
    expect(fix('a && b || c')).toBeNull()
    expect(fix('a || b || c')).toBeNull()
    expect(fix('a && b; c')).toBeNull() // c must run either way
    expect(fix('a && ')).toBeNull()
    expect(fix('&& a')).toBeNull()
    expect(fix('echo "open && b')).toBeNull()
  })
  it('says what it did', () => {
    expect(fixPowerShellChains('a && b')!.note).toMatch(
      /no `&&`.*ran it as: a; if \(\$\?\) \{ b \}/
    )
  })
})

describe('run_command goes through the rewrite before the safety gate', () => {
  it('the gate, the terminal and the answer all see the command that really runs', async () => {
    const { ToolRegistry } = await import('../../src/main/agent/tools')
    const ran: string[] = []
    const gated: string[] = []
    const terminal = {
      call: async (c: { command?: string }) => {
        ran.push(c.command ?? '')
        return { ok: true, text: '[exit code 0 · 0.1s]\nok' }
      },
      interrupt: () => undefined
    }
    const safety = {
      gate: async (_n: string, a: Record<string, unknown>) => {
        gated.push(String(a['command']))
        return { allow: true }
      },
      finish: () => undefined
    }
    const reg = new ToolRegistry(
      terminal as never,
      undefined,
      () => 'C:\\work',
      undefined,
      undefined,
      undefined,
      safety as never
    )
    const out = await reg.execute('run_command', { command: 'npm install qrcode && node qr.js' })
    const want = 'npm install qrcode; if ($?) { node qr.js }'
    expect(gated).toEqual([want])
    expect(ran).toEqual([want])
    expect(out.text).toMatch(/^\[note: Windows PowerShell 5\.1 has no `&&`/)
    expect(out.text).toContain('[exit code 0')
  })
})
