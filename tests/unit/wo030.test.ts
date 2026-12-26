import { expect, it } from 'vitest'
import { Inspector, mask, maskEntries } from '../../src/main/web/inspector'

it('masks secrets', () => {
  expect(mask('Bearer abc.def token=hunter2 pw is zzz', ['zzz'])).not.toMatch(/abc|hunter2|zzz/)
  expect(maskEntries({ authToken: 'x1', theme: 'dark' })).toEqual({
    authToken: '[masked]',
    theme: 'dark'
  })
})

it('records console errors and failed requests', () => {
  const i = new Inspector()
  i.on('Runtime.consoleAPICalled', { type: 'error', args: [{ value: 'boom' }] })
  const request = { method: 'GET', url: 'https://a.example/x' }
  i.on('Network.requestWillBeSent', { requestId: '1', timestamp: 1, request })
  i.on('Network.responseReceived', { requestId: '1', timestamp: 1.5, response: { status: 404 } })
  expect(i.console('error')).toBe('[error] boom')
  expect(i.network(true)).toBe('404 GET https://a.example/x 500ms')
  expect(i.errors()).toBe(1)
})

it('starts a fresh log when the page loads again', () => {
  const i = new Inspector()
  const load = (id: string) =>
    i.on('Network.requestWillBeSent', {
      type: 'Document',
      requestId: id,
      loaderId: id,
      frameId: 'main',
      timestamp: 1,
      request: { method: 'GET', url: 'https://a.example/' }
    })
  load('1')
  i.on('Runtime.consoleAPICalled', { type: 'error', args: [{ value: 'old' }] })
  load('2')
  expect(i.errors()).toBe(0)
})

it('leaves an empty sessionStorage readable', () => {
  expect(mask('{"sessionStorage":{}}')).toBe('{"sessionStorage":{}}')
})

it('points to other levels when the filter finds nothing', () => {
  const i = new Inspector()
  i.note('error', 'boom')
  expect(i.console('log')).toContain('error')
  expect(i.errorText()).toBe('boom')
})
