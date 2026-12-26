import type { IncomingHttpHeaders } from 'node:http'
import { Readable } from 'node:stream'
import { AuthwardError } from '@authward/core'
import { describe, expect, it } from 'vitest'
import {
  assertAllowedMethod,
  type NodeRequest,
  requestUrl,
  toWebRequest,
  validateHost,
} from '../src'

function fakeRequest(init: {
  method?: string
  url?: string
  headers?: IncomingHttpHeaders
  body?: unknown
  rawBody?: unknown
}): NodeRequest {
  const stream = Readable.from([] as Uint8Array[])
  return Object.assign(stream, {
    method: init.method ?? 'POST',
    url: init.url ?? '/api/auth/webhook',
    headers: init.headers ?? { host: 'a.test', 'content-type': 'application/json' },
    socket: {},
    ...(init.body !== undefined ? { body: init.body } : {}),
    ...(init.rawBody !== undefined ? { rawBody: init.rawBody } : {}),
  }) as unknown as NodeRequest
}

describe('@authward/node rawBody string support and shared helpers', () => {
  it('preserves exact bytes when request.rawBody is a string alongside a parsed body', async () => {
    const raw = '{"b":  2, "a": 1}\n'
    const req = fakeRequest({
      body: { a: 1, b: 2 },
      rawBody: raw,
    })

    const web = await toWebRequest(req)

    expect(await web.text()).toBe(raw)
  })

  it('uses string rawBody even when body is an empty object with readableDidRead=false', async () => {
    const raw = '{"event":"paid"}'
    const req = fakeRequest({
      body: {},
      rawBody: raw,
    })

    expect(req.readableDidRead).toBe(false)
    const web = await toWebRequest(req)

    expect(await web.text()).toBe(raw)
  })

  it('enforces maxBodySize on string rawBody', async () => {
    const req = fakeRequest({ rawBody: 'x'.repeat(65) })

    await expect(toWebRequest(req, { maxBodySize: 64 })).rejects.toMatchObject({
      code: 'PAYLOAD_TOO_LARGE',
      status: 413,
    })
  })

  it('exports validateHost rejecting malicious host headers', () => {
    expect(validateHost('app.test:3000', 'https')).toBe('app.test:3000')
    expect(validateHost(undefined, 'http')).toBe('localhost')
    for (const bad of [
      '',
      'localhost/api/auth/admin?x=',
      'victim.com@evil.com',
      'evil.com\\path',
      ['a.test', 'b.test'],
    ]) {
      expect(() => validateHost(bad, 'https')).toThrow(AuthwardError)
    }
  })

  it('exports assertAllowedMethod blocking CONNECT, TRACE and TRACK case-insensitively', () => {
    expect(() => assertAllowedMethod('GET')).not.toThrow()
    expect(() => assertAllowedMethod('POST')).not.toThrow()
    for (const method of ['CONNECT', 'TRACE', 'TRACK', 'trace', 'connect']) {
      expect(() => assertAllowedMethod(method)).toThrow(AuthwardError)
    }
  })

  it('exports requestUrl normalizing paths and rejecting malformed or backslash URLs', () => {
    expect(requestUrl('/api/auth/ok?a=1', 'https://app.test').href).toBe(
      'https://app.test/api/auth/ok?a=1',
    )
    expect(requestUrl('//evil.test/api', 'https://app.test').origin).toBe('https://app.test')
    expect(requestUrl('http://evil.test/api', 'https://app.test').href).toBe('https://app.test/api')
    for (const bad of ['/\\evil.test', '\\\\evil.test/api', 'http://[', '/ok\r\nx']) {
      expect(() => requestUrl(bad, 'https://app.test')).toThrow(AuthwardError)
    }
  })
})
