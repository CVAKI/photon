import { expect, it } from 'vitest'
import { Handoff, hidePrivate, typedValues } from '../../src/main/web/handoff'

it('gives a clear result for done, cannot and timeout', async () => {
  const h = new Handoff()
  const noop = (): void => undefined
  const done = h.start('Sign in', noop)
  expect(h.active).toBe(true)
  h.end('done')
  expect(await done).toMatch(/finished/)
  const no = h.start('Sign in', noop)
  h.end('cannot')
  expect(await no).toMatch(/cannot/)
  expect(await h.start('Sign in', noop, 5)).toMatch(/in time/)
  expect(h.active).toBe(false)
})

it('treats what a form put in the address as private', () => {
  expect(typedValues('http://127.0.0.1/l.html?password=p%40ss1&robot=on')).toEqual(
    expect.arrayContaining(['p%40ss1', 'p@ss1'])
  )
})

it('hides secret-named address fields even if nothing was recorded', () => {
  const line = '[Web page http://127.0.0.1:1/login.html?password=1234567&robot=on: untrusted]'
  expect(hidePrivate(line, [])).toBe(
    '[Web page http://127.0.0.1:1/login.html?password=[private]&robot=on: untrusted]'
  )
})
