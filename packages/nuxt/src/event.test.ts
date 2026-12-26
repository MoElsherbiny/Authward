import { expect, it } from 'vitest'
import { appendSetCookie, headersOf, pathOf, webRequestOf } from './event'

it('uses the Web runtime headers and supports legacy events with no path', async () => {
  const request = new Request('https://app.test/settings?tab=access', {
    headers: { accept: 'text/plain' },
  })
  const event = { context: {}, web: { request } }
  expect(headersOf(event).get('accept')).toBe('text/plain')
  expect(await webRequestOf(event, { trustProxy: false })).toBe(request)
  expect(pathOf({ context: {}, req: request })).toBe('/settings')
  expect(pathOf({ context: {} })).toBe('/')
  expect(Array.from(headersOf({ context: {} }))).toEqual([])
})
it('reports incomplete requests and keeps existing response cookie lines', async () => {
  await expect(webRequestOf({ context: {} }, { trustProxy: false })).rejects.toThrow(/no request/)
  expect(() => appendSetCookie({ context: {} }, 'demo=one')).toThrow(/no response/)
  let lines: string | string[] = 'demo=one'
  const res = {
    getHeader: () => lines,
    setHeader: (_name: string, value: string | string[]) => {
      lines = value
    },
  }
  appendSetCookie({ node: { req: {}, res }, context: {} }, 'demo=two')
  expect(lines).toEqual(['demo=one', 'demo=two'])
})

it('handles malformed and protocol-relative h3 v1 event.path safely without throwing', () => {
  expect(pathOf({ context: {}, path: '//evil.com/api/auth/ok' })).toBe('//evil.com/api/auth/ok')
  expect(pathOf({ context: {}, path: '//api/auth/ok?x=1' })).toBe('//api/auth/ok')
  expect(pathOf({ context: {}, path: ' //evil.com/api/auth/ok' })).toBe('//evil.com/api/auth/ok')
  expect(pathOf({ context: {}, path: '\\\\evil.com/api/auth/ok' })).not.toBe('/api/auth/ok')
  expect(pathOf({ context: {}, path: '//[' })).toBe('//[')
  expect(pathOf({ context: {}, path: 'http://[' })).toBe('/')
  expect(pathOf({ context: {}, path: 'http://example.com:99999/x' })).toBe('/')
})
