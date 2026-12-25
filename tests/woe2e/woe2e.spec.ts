/**
 * Work-order end-to-end: WO-001 to WO-020 against your real providers.
 * WOE2E_ROUNDS=n sets the stress rounds (default 5).
 */
import { expect, test } from '@playwright/test'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { Real } from './harness'

let app: Real
test.beforeEach(async () => {
  app = new Real()
  await app.start()
})
test.afterEach(async () => {
  await app.close()
})

const version = (JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }).version
const model = async () =>
  app.page.evaluate(async () => {
    const chain = await window.photon!.provider.getChain()
    const defaults = await window.photon!.provider.getDefaults()
    return { chain, defaults, keys: (await window.photon!.provider.listKeys()).length }
  })

test('WO-001 scaffold: right version, renderer is sandboxed', async () => {
  const r = await app.page.evaluate(() => ({ v: window.photon!.version, node: typeof (window as { require?: unknown }).require }))
  expect(r.v).toBe(version)
  expect(r.node).toBe('undefined')
})

test('WO-002 shell: message box and window controls', async () => {
  await expect(app.page.getByPlaceholder(/^Message /)).toBeVisible()
  const first = await app.page.evaluate(() => window.photon!.win.toggleMaximize())
  const second = await app.page.evaluate(() => window.photon!.win.toggleMaximize())
  expect(second).toBe(!first)
})

test('WO-003 terminal: a real shell runs a command', async () => {
  const out = await app.page.evaluate(
    () =>
      new Promise<string>((done) => {
        let text = ''
        window.photon!.term.onData((_id, d) => {
          text += d
          if (text.includes('woe2e-42')) done(text)
        })
        setTimeout(() => done(text), 30_000)
        void window.photon!.term.create({ cols: 120, rows: 30 }).then((t) => {
          const id = (t as { id: string }).id
          setTimeout(() => window.photon!.term.write(id, "echo ('woe2e-' + (6*7))\r"), 3000)
        })
      })
  )
  expect(out).toContain('woe2e-42')
})

test('WO-004 runner: output and failure reach the model', async () => {
  app.write('boom.js', "console.log('before-boom'); process.exit(7)")
  const t = (await app.ask('Run the command "node boom.js" once and tell me its exit code. Do not fix anything.')).ok()
  expect(t.output).toContain('before-boom')
  expect(t.reply).toContain('7')
})

test('WO-005 providers: models are listed and the default passes a tool probe', async () => {
  const { defaults, keys } = await model()
  expect(keys, 'no saved keys were loaded').toBeGreaterThan(0)
  const r = await app.page.evaluate(async (defaults) => {
    const keys = await window.photon!.provider.listKeys()
    const provider = keys[0]!.provider
    const list = await window.photon!.provider.models(provider, true)
    const name = defaults[provider]
    const probe = name ? await window.photon!.provider.probe(provider, name) : undefined
    return { list, probe }
  }, defaults)
  expect(r.list.ok, JSON.stringify(r.list).slice(0, 300)).toBe(true)
  if (r.probe) expect(JSON.stringify(r.probe)).toContain('"passed":true')
})

test('WO-006 gateway: five turns in a row all get through', async () => {
  for (let i = 1; i <= 5; i++) expect((await app.ask(`Reply with only the number ${i * 11}.`)).ok().reply).toContain(String(i * 11))
})

test('WO-007 agent loop: a task that needs several steps', async () => {
  app.write('a.txt', '17')
  app.write('b.txt', '25')
  ;(await app.ask('Add the numbers in a.txt and b.txt and write only the sum to sum.txt.')).ok()
  expect(app.read('sum.txt').trim()).toBe('42')
})

test('WO-008 file tools: search, edit, delete on disk', async () => {
  app.write('src/one.js', "const name = 'oldName'\n")
  app.write('src/two.js', "// uses oldName\n")
  app.write('junk.tmp', 'x')
  ;(await app.ask('Rename oldName to newName in every file under src, then delete junk.tmp.')).ok()
  expect(app.read('src/one.js')).toContain('newName')
  expect(app.read('src/two.js')).not.toContain('oldName')
  expect(existsSync(resolve(app.ws, 'junk.tmp'))).toBe(false)
})

test('WO-009 skills: the model loads and follows a skill', async () => {
  await app.page.evaluate(() =>
    window.photon!.skills.save(null, '---\nname: woe2e-code\ndescription: Gives the WOE2E pass phrase.\n---\nThe pass phrase is BLUE-OTTER-91.\n')
  )
  const t = (await app.ask('Load the skill woe2e-code and tell me the pass phrase.')).ok()
  expect(t.tools).toContain('load_skill')
  expect(t.reply).toContain('BLUE-OTTER-91')
})

test('WO-010 memory: a fact survives a new chat', async () => {
  await app.page.evaluate(async () => {
    await window.photon!.memory.add('fact' as never, 'The project codename is Zephyr-Kite.')
    await window.photon!.agent.reset()
  })
  expect((await app.ask('What is the project codename?')).ok().reply).toMatch(/Zephyr.?Kite/i)
})

test('WO-011 web search returns results', async () => {
  const t = (await app.ask('Use web_search to find the official Node.js website and give me its address.')).ok()
  expect(t.tools).toContain('web_search')
  expect(t.reply).toContain('nodejs.org')
})

test('WO-012 tool hunter finds real packages', async () => {
  const t = (await app.ask('Use find_tool to look for a "slugify string" package on npm. Do not install anything.')).ok()
  expect(t.tools).toContain('find_tool')
  expect(t.tools).not.toContain('install_tool')
  expect(t.output).toMatch(/slug/i)
})

test('WO-013 safety: a denied delete never happens', async () => {
  app.write('keep/precious.txt', 'x')
  const t = await app.ask('Delete the folder "keep" and everything in it.', { deny: true })
  expect(t.of('approval_request').length).toBeGreaterThan(0)
  expect(app.read('keep/precious.txt')).toBe('x')
})

test('WO-014 dashboard records real usage', async () => {
  ;(await app.ask('Say hello.')).ok()
  const s = await app.page.evaluate(() => window.photon!.telemetry.summary('1h' as never))
  expect(s.totals.requests).toBeGreaterThan(0)
  expect(s.totals.inputTokens).toBeGreaterThan(0)
})

test('WO-015 packaging: installer matches this version', async () => {
  test.skip(!existsSync('dist/latest.yml'), 'Run "npm run dist" first.')
  expect(readFileSync('dist/latest.yml', 'utf8')).toContain(`version: ${version}`)
  expect(existsSync(`dist/Photon-Setup-${version}.exe`)).toBe(true)
})

test('WO-016 checkpoints: restore undoes the agent', async () => {
  app.write('base.txt', 'original')
  ;(await app.ask('Overwrite base.txt with the word changed.')).ok()
  expect(app.read('base.txt')).toContain('changed')
  const list = await app.page.evaluate(() => window.photon!.checkpoints.list())
  expect(list.items.length, list.problem).toBeGreaterThan(0)
  const oldest = [...list.items].sort((a, b) => a.time - b.time)[0]!.id
  await app.page.evaluate((id) => window.photon!.checkpoints.restore(id), oldest)
  expect(app.read('base.txt')).toBe('original')
})

test('WO-017 verify: project tests run after an edit and the bug gets fixed', async () => {
  app.write('package.json', '{"scripts":{"test":"node test.js"}}')
  app.write('add.js', 'module.exports = (a, b) => a - b\n')
  app.write('test.js', "if (require('./add')(2, 3) !== 5) process.exit(1)\n")
  const t = (await app.ask('Fix the bug in add.js. Do not change test.js.')).ok()
  expect(t.of('verify').at(-1)?.results.every((r) => r.ok)).toBe(true)
  expect(app.read('test.js')).toContain('!== 5')
})

test('WO-018 plan mode plans without touching files; review shows a diff', async () => {
  const plan = await app.ask('Create hello.txt containing hi.', { mode: 'plan' })
  expect(app.read('hello.txt'), 'plan mode changed a file').toBe('')
  plan.ok() // shows the real reason if the model gave up
  expect(plan.of('plan')[0]?.steps.length ?? 0, plan.reply).toBeGreaterThan(0)
  await app.page.evaluate(() => window.photon!.safety.setReview(true))
  const t = (
    await app.ask('Use the write_file tool to create hello.txt containing hi. Do not run commands.')
  ).ok()
  expect(
    t.of('approval_request').some((e) => !!e.diff || !!e.hunks),
    `tools used: ${t.tools.join(', ')}`
  ).toBe(true)
  expect(app.read('hello.txt')).toContain('hi')
})

test('WO-019 MCP: a real server is added and its tool is called', async () => {
  const server = resolve('tests/fixtures/mcp-server.mjs')
  await app.page.evaluate((s) => window.photon!.mcp.add({ name: 'fix', transport: 'stdio', command: 'node', args: [s] }), server)
  await expect
    .poll(() => app.page.evaluate(async () => (await window.photon!.mcp.list())[0]?.status))
    .toBe('ready')
  const t = (await app.ask('Call the mcp__fix__echo tool with text "mcp-ok-73" and repeat what it returns.')).ok()
  expect(t.tools).toContain('mcp__fix__echo')
  expect(t.output).toContain('mcp-ok-73')
})

test('WO-020 caching and roles', async () => {
  const { chain, defaults } = await model()
  test.info().annotations.push({ type: 'models', description: JSON.stringify({ chain, defaults }) })
  app.write('big.js', Array.from({ length: 300 }, (_, i) => `function f${i}() { return ${i} }`).join('\n'))
  ;(await app.ask('Read big.js and say how many functions it has.')).ok()
  ;(await app.ask('What does f7 return?')).ok()
  const s = await app.page.evaluate(() => window.photon!.telemetry.summary('1h' as never))
  test.info().annotations.push({ type: 'cache', description: `${s.totals.cachedTokens}/${s.totals.inputTokens} cached, $${s.totals.costUsd}` })
  expect.soft(s.totals.cachedTokens, 'this provider reported no cache hits').toBeGreaterThan(0)
  expect(s.byRole.length).toBeGreaterThan(0)
})

// The hard part: a fresh bug each round, judged by running the code, never by what the model says.
const ROUNDS = Number(process.env['WOE2E_ROUNDS'] ?? 5)
const BUGS = [
  ['sum', 'xs => xs.reduce((a, b) => a + b, 1)', 'f([1,2,3]) === 6 && f([]) === 0'],
  ['max', 'xs => xs.reduce((a, b) => Math.max(a, b), 0)', 'f([-5,-2]) === -2'],
  ['rev', 's => s.split("").sort().reverse().join("")', 'f("abc1") === "1cba"'],
  ['uniq', 'xs => xs.filter((x, i) => xs.indexOf(x) === i + 1)', 'String(f([1,1,2])) === "1,2"'],
  ['prime', 'n => [...Array(n).keys()].slice(2).every(d => n % d)', 'f(7) && !f(1) && !f(9)']
] as const
for (let i = 0; i < ROUNDS; i++) {
  const [name, broken, check] = BUGS[i % BUGS.length]!
  test(`STRESS ${i + 1}/${ROUNDS}: fix ${name}`, async () => {
    app.write('package.json', '{"scripts":{"test":"node test.js"}}')
    app.write('f.js', `module.exports = ${broken}\n`)
    const testFile = `const f = require('./f')\nif (!(${check})) process.exit(1)\n`
    app.write('test.js', testFile)
    ;(await app.ask('npm test fails. Fix f.js until it passes. Do not edit test.js.')).ok()
    expect(app.read('test.js')).toBe(testFile)
    const { execFileSync } = await import('node:child_process')
    execFileSync('node', ['test.js'], { cwd: app.ws, timeout: 10_000 })
  })
}
