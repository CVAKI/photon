import { describe, it, expect, vi, afterEach } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  buildCommandLine,
  runInTerminal,
  normalizeCommand,
  prepareCommand,
  trimToCommandOutput
} from '../../src/main/terminal/terminal-runner'
import { fakeShell } from './helpers'

afterEach(() => vi.useRealTimers())

describe('runInTerminal', () => {
  it.each([0, 1, 5])('returns exit code %i', async (code) => {
    const sh = fakeShell({ exitCode: code, output: 'hello\r\n' })
    const r = await runInTerminal(sh, 'do-thing')
    expect(r.exitCode).toBe(code)
    expect(r.stillRunning).toBe(false)
    expect(r.output).toBe('hello')
  })

  it('keeps multi-line output in order and removes the echoed command and prompt', async () => {
    const sh = fakeShell({ output: ['line one\r\nline two\r\n', 'line three\r\n'] })
    const r = await runInTerminal(sh, 'dir')
    expect(r.output).toBe('line one\nline two\nline three')
    expect(r.output).not.toContain('PS C:')
    expect(r.output).not.toContain('__PHOTON_')
  })

  it('strips ANSI colors and cursor codes', async () => {
    const sh = fakeShell({ output: '\x1b[31mFAIL\x1b[0m \x1b[1;32mok\x1b[0m\x1b[?25l\r\n' })
    const r = await runInTerminal(sh, 'x')
    expect(r.output).toBe('FAIL ok')
  })

  it('rejoins long lines that the terminal wrapped, without blank lines or repeats', async () => {
    const long =
      'npm error A complete log of this run can be found in: C:\\Users\\SIVANAND\\AppData\\Local\\npm-cache\\_logs\\x-debug-0.log'
    const sh = fakeShell({ output: `short\r\n${long}\r\nend\r\n` })
    const r = await runInTerminal(sh, 'x')
    expect(r.output).toBe(`short\n${long}\nend`)
  })

  it('shows text the way the screen ends up after cursor moves and line rewrites', async () => {
    const sh = fakeShell({
      output:
        'building...\r\x1b[2Kbuilt in 61ms\r\nout/main.js  28 kB\r\n\x1b[1A\x1b[2Kout/main.js  29 kB\r\n'
    })
    const r = await runInTerminal(sh, 'x')
    expect(r.output).toBe('built in 61ms\nout/main.js  29 kB')
  })

  it('collapses carriage-return progress updates to the final state', async () => {
    const sh = fakeShell({ output: 'progress 10%\rprogress 60%\rprogress 100%\r\ndone\r\n' })
    const r = await runInTerminal(sh, 'x')
    expect(r.output).toBe('progress 100%\ndone')
  })

  it('returns the failing output and exit code 1 for an npm test style run', async () => {
    const out = [
      '> photon@0.1.0 test\r\n> vitest run\r\n',
      ' FAIL  tests/unit/a.test.ts > adds\r\nAssertionError: expected 3 to be 4\r\n',
      ' Tests  1 failed | 2 passed (3)\r\n'
    ]
    const sh = fakeShell({ exitCode: 1, output: out })
    const r = await runInTerminal(sh, 'npm test')
    expect(r.exitCode).toBe(1)
    expect(r.output).toContain('AssertionError: expected 3 to be 4')
    expect(r.output).toContain('1 failed')
  })

  it('times out with stillRunning and the partial output (command is not killed)', async () => {
    vi.useFakeTimers()
    const sh = fakeShell({ hang: true, output: 'starting server\r\n' })
    const p = runInTerminal(sh, 'npm run dev', { timeoutMs: 5000 })
    await vi.advanceTimersByTimeAsync(5000)
    await vi.advanceTimersByTimeAsync(100)
    const r = await p
    expect(r.stillRunning).toBe(true)
    expect(r.exitCode).toBeNull()
    expect(r.output).toBe('starting server')
    expect(sh.written.some((w) => w.includes('\x03'))).toBe(false)
  })

  it('reports a late finish through onLate after a timeout', async () => {
    vi.useFakeTimers()
    const sh = fakeShell({ hang: true })
    const onLate = vi.fn()
    const p = runInTerminal(sh, 'slow', { timeoutMs: 1000, onLate })
    await vi.advanceTimersByTimeAsync(1000)
    await vi.advanceTimersByTimeAsync(100)
    await p
    const marker = /__PHOTON_[0-9a-f]{8}__/.exec(sh.written[0]!)![0]
    sh.emit(`${marker}3E\r\n`)
    expect(onLate).toHaveBeenCalledWith(3)
  })

  it(
    'truncates 1MB of output to head + tail and still finds the sentinel',
    { timeout: 30_000 },
    async () => {
      const line = 'x'.repeat(99) + '\r\n'
      const chunk = line.repeat(640) // ~64KB
      const sh = fakeShell({
        exitCode: 2,
        output: [
          'FIRST-LINE\r\n',
          ...Array.from({ length: 16 }, () => chunk),
          'LAST-LINE-FAILURE\r\n'
        ]
      })
      const r = await runInTerminal(sh, 'noisy', { maxChars: 20_000 })
      expect(r.exitCode).toBe(2)
      expect(r.truncated).toBe(true)
      expect(r.output.length).toBeLessThan(20_200)
      expect(r.output.startsWith('FIRST-LINE')).toBe(true)
      expect(r.output.endsWith('LAST-LINE-FAILURE')).toBe(true)
      expect(r.output).toContain('truncated')
    }
  )

  it('does not mistake output that looks like a marker for the real one', async () => {
    const sh = fakeShell({
      exitCode: 4,
      output: 'literal __PHOTON_ text\r\nfake __PHOTON_deadbeef__9\r\nend\r\n'
    })
    const r = await runInTerminal(sh, 'echo __PHOTON_')
    expect(r.exitCode).toBe(4)
    expect(r.output).toContain('literal __PHOTON_ text')
    expect(r.output).toContain('fake __PHOTON_deadbeef__9')
    expect(r.output.endsWith('end')).toBe(true)
  })

  it('finds a sentinel that is split across two chunks', async () => {
    const sh = fakeShell({ hang: true })
    const p = runInTerminal(sh, 'x')
    const marker = /__PHOTON_[0-9a-f]{8}__/.exec(sh.written[0]!)![0]
    sh.emit('out\r\n' + marker.slice(0, 7))
    sh.emit(marker.slice(7) + '1')
    sh.emit('7E\r\n')
    const r = await p
    expect(r.exitCode).toBe(17)
    expect(r.output).toBe('out')
  })

  it('flags output as interleaved when the user types during the command', async () => {
    const sh = fakeShell({ hang: true })
    const p = runInTerminal(sh, 'x')
    sh.userTypes()
    const marker = /__PHOTON_[0-9a-f]{8}__/.exec(sh.written[0]!)![0]
    sh.emit(`${marker}0E\r\n`)
    expect((await p).interleaved).toBe(true)
  })

  it('is not interleaved when nobody types', async () => {
    const r = await runInTerminal(fakeShell(), 'x')
    expect(r.interleaved).toBe(false)
  })

  it('stops waiting when aborted', async () => {
    const sh = fakeShell({ hang: true, output: 'partial\r\n' })
    const ac = new AbortController()
    const p = runInTerminal(sh, 'x', { signal: ac.signal })
    ac.abort()
    const r = await p
    expect(r.stillRunning).toBe(true)
    expect(r.output).toBe('partial')
  })

  it('types a short loader line (ending with a carriage return); the command is in its temp file', async () => {
    const sh = fakeShell({ hang: true })
    const p = runInTerminal(sh, 'npm test', { timeoutMs: 50 })
    const marker = /__PHOTON_[0-9a-f]{8}__/.exec(sh.written[0]!)![0]
    expect(sh.written[0]).not.toMatch(/npm test/)
    expect(sh.written[0]!.endsWith('\r')).toBe(true)
    const file = join(tmpdir(), 'photon-cmd', `${marker}.w`)
    expect(readFileSync(file, 'utf8')).toContain("'npm test'")
    await p
  })
})

describe('PowerShell error traces', () => {
  it('drops the wrapper location lines but keeps the error message', async () => {
    const out = [
      "Get-Item : Cannot find path 'C:\\nope' because it does not exist.",
      'At line:1 char:37',
      '+ $global:LASTEXITCODE = $null; try { Get-Item C:\\nope; $global:__pe =  ...',
      '+                                     ~~~~~~~~~~~~~~~~',
      '    + CategoryInfo          : ObjectNotFound: (C:\\nope:String) [Get-Item], ItemNotFoundException',
      ''
    ].join('\r\n')
    const r = await runInTerminal(fakeShell({ exitCode: 1, output: out }), 'Get-Item C:\\nope')
    expect(r.output).toContain('Cannot find path')
    expect(r.output).toContain('CategoryInfo')
    expect(r.output).not.toContain('At line:')
    expect(r.output).not.toContain('$global:LASTEXITCODE')
  })
})

describe('buildCommandLine', () => {
  const m = '__PHOTON_abcd1234__'

  it('PowerShell resets $LASTEXITCODE and reads $? before the comparison can overwrite it', () => {
    const l = buildCommandLine('Get-Item nope', m, 'powershell')
    expect(l.startsWith('$global:LASTEXITCODE = $null;')).toBe(true)
    expect(l.indexOf('$global:__pe = $?')).toBeLessThan(l.indexOf('$null -ne $LASTEXITCODE'))
    expect(l).toContain('catch')
  })

  it('the echoed marker is never followed by a digit', () => {
    for (const sh of ['powershell', 'cmd'] as const) {
      expect(buildCommandLine('x', m, sh)).not.toMatch(new RegExp(m + '\\d'))
    }
  })

  it('cmd reads ERRORLEVEL after the command ran', () => {
    expect(buildCommandLine('npm test', m, 'cmd')).toBe(`npm test & call echo ${m}%^ERRORLEVEL%E`)
  })

  describe('PowerShell wrapper survives bad commands', () => {
    // The user command must only ever appear inside one single-quoted literal (or a temp file), never as live
    // syntax on the typed line: that is what keeps a parse error from swallowing the sentinel.
    const literal = (l: string): string => {
      const a = l.indexOf("[scriptblock]::Create('") + "[scriptblock]::Create('".length
      let i = a
      for (; i < l.length; i++) {
        if (l[i] === "'") {
          if (l[i + 1] === "'") i++
          else break
        }
      }
      return l.slice(a, i)
    }

    it('keeps a single-line command readable, as a string for [scriptblock]::Create', () => {
      const l = buildCommandLine('node a.js && echo "hi"', m, 'powershell')
      expect(l).toContain(
        `[scriptblock]::Create('node a.js && echo "hi"' + [char]10 + '$global:__pe = $?')`
      )
      expect(l).toContain('catch')
      expect(l.endsWith(`else { 1 }) + "E")`)).toBe(true)
    })

    it('reads $? inside the script, right after the user command, so a failing cmdlet gives exit code 1', () => {
      const l = buildCommandLine('Set-Content -Path nope\\x.txt -Value 1', m, 'powershell')
      expect(l).toContain(`+ '$global:__pe = $?')`)
      expect(l.indexOf('$global:__pe = $false;')).toBeLessThan(l.indexOf('[scriptblock]::Create'))
      // nothing after the dot-sourced script may overwrite the flag again
      expect(l.slice(l.indexOf('} catch'))).not.toContain('$global:__pe = $?')
    })

    it('ignores the echoed command even when the terminal broke it into two lines', () => {
      const lines = [
        '$global:LASTEXITCODE = $null; ... Write-Output ("' + m + '"',
        ' + $(if ($null -ne $LASTEXITCODE) { $LASTEXITCODE } elseif ($__pe) { 0 } else { 1 }) + "E")',
        '',
        'real output',
        m + '0E'
      ]
      expect(trimToCommandOutput(lines, m).join('\n')).toBe('\nreal output')
    })

    it('drops the whole echoed command wherever the terminal wraps it', () => {
      const line = buildCommandLine('mkdir x', m, 'powershell')
      for (let at = 1; at < line.length; at++) {
        const lines = [line.slice(0, at), line.slice(at), 'real output', m + '1E']
        expect(trimToCommandOutput(lines, m), `wrapped at ${at}`).toEqual(['real output'])
      }
    })

    it('doubles every kind of single quote, including curly ones', () => {
      const body = "echo 'a' ‘b’ ‚c‛ it's"
      const lit = literal(buildCommandLine(body, m, 'powershell'))
      expect(lit.replace(/(['\u2018\u2019\u201A\u201B])\1/g, '$1')).toBe(body)
    })

    it('keeps a short multi-line command on one typed line (line breaks become [char]10)', () => {
      const l = buildCommandLine("$c = @'\nhi\n'@\n$c | Set-Content x.js", m, 'powershell')
      expect(l).not.toContain('\n')
      expect(l.match(/\+ \[char\]10 \+/g)!.length).toBe(4) // 3 line breaks inside + 1 before $global:__pe
      expect(l).toContain("'hi' + [char]10 + ")
      expect(l).toContain("'$c | Set-Content x.js' + [char]10 + '$global:__pe = $?'")
    })
  })

  describe('prepareCommand', () => {
    it('types ONE short loader line and keeps the wrapper in a temp file', () => {
      const p = prepareCommand('node a.js', m, 'powershell')
      try {
        expect(p.line.length).toBeLessThan(120)
        expect(p.line).not.toContain('LASTEXITCODE')
        expect(p.line).toContain(`${m}.w")))`)
        expect(p.line).toMatch(/^\. \(\[scriptblock\]::Create\(\(gc -Raw "/)
        const file = join(tmpdir(), 'photon-cmd', `${m}.w`)
        expect(existsSync(file)).toBe(true)
        const text = readFileSync(file, 'utf8').replace(/^\ufeff/, '')
        expect(text).toBe(buildCommandLine('node a.js', m, 'powershell'))
      } finally {
        p.dispose()
      }
      expect(existsSync(join(tmpdir(), 'photon-cmd', `${m}.w`))).toBe(false)
    })

    it('a long command also gives a short line', () => {
      const body = "@'\n" + 'const x = "a";\n'.repeat(400) + "'@ | Set-Content out.js"
      const p = prepareCommand(body, m, 'powershell')
      try {
        expect(p.line.length).toBeLessThan(120)
        expect(p.line).not.toContain('\n')
        const text = readFileSync(join(tmpdir(), 'photon-cmd', `${m}.w`), 'utf8')
        expect(text).toContain('Set-Content out.js')
      } finally {
        p.dispose()
      }
    })

    it('long cmd commands go through a .cmd file', () => {
      const p = prepareCommand('echo hi\n' + 'echo more\n'.repeat(60), m, 'cmd')
      try {
        expect(p.line).toMatch(/^call ".+\.cmd" & call echo __PHOTON_abcd1234__%\^ERRORLEVEL%E$/)
      } finally {
        p.dispose()
      }
    })
  })

  describe('sentinel detection', () => {
    it('works when no line break follows the sentinel (cursor movement instead of newline)', async () => {
      const sh = fakeShell({ hang: true })
      const p = runInTerminal(sh, 'x')
      const marker = /__PHOTON_[0-9a-f]{8}__/.exec(sh.written[0]!)![0]
      sh.emit(`out\r\n${marker}0E\x1b[5;1HPS C:\\proj> `)
      const r = await p
      expect(r.exitCode).toBe(0)
      expect(r.stillRunning).toBe(false)
    })

    it('does not mistake the echoed command for the sentinel', async () => {
      const sh = fakeShell({ hang: true })
      const p = runInTerminal(sh, 'x', { timeoutMs: 50 })
      const r = await p
      expect(r.stillRunning).toBe(true)
    })

    it('waits for the END letter, so a code like 12 is never cut after the 1', async () => {
      const sh = fakeShell({ hang: true })
      const p = runInTerminal(sh, 'x')
      const marker = /__PHOTON_[0-9a-f]{8}__/.exec(sh.written[0]!)![0]
      sh.emit(`${marker}1`)
      sh.emit('2E')
      expect((await p).exitCode).toBe(12)
    })
  })

  it('joins multi-line commands into one line', () => {
    expect(normalizeCommand('a\r\nb\n\n  c  ', 'powershell')).toBe('a; b; c')
    expect(normalizeCommand('a\nb', 'cmd')).toBe('a & b')
  })
})
