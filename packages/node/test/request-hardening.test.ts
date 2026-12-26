import { createServer, type IncomingHttpHeaders, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { Readable } from 'node:stream'
import { TLSSocket } from 'node:tls'
import { AuthwardError } from '@authward/core'
import { afterEach, describe, expect, it } from 'vitest'
import { type NodeRequest, toNodeHandler, toWebRequest } from '../src'
import { makeServer } from './server'

const servers: Server[] = []
afterEach(() => {
  for (const server of servers.splice(0)) server.close()
})

async function listen(server: Server): Promise<string> {
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

function fakeRequest(init: {
  method?: string
  url?: string
  headers?: IncomingHttpHeaders
  body?: unknown
  tls?: boolean
}): NodeRequest {
  const stream = Readable.from([] as Uint8Array[])
  const socket = init.tls ? Object.create(TLSSocket.prototype) : {}
  return Object.assign(stream, {
    method: init.method ?? 'POST',
    url: init.url ?? '/api/auth/ok',
    headers: init.headers ?? { host: 'a.test' },
    socket,
    ...(init.body !== undefined ? { body: init.body } : {}),
  }) as unknown as NodeRequest
}

async function expectErrorCode(
  promise: Promise<unknown>,
  code: string,
  status: number,
): Promise<void> {
  try {
    await promise
    expect.unreachable(`Expected ${code}`)
  } catch (error) {
    expect(error).toBeInstanceOf(AuthwardError)
    const authError = error as AuthwardError
    expect(authError.code).toBe(code)
    expect(authError.status).toBe(status)
  }
}

describe('@authward/node request hardening', () => {
  it('enforces maxBodySize from content-length without reading the stream', async () => {
    let pulled = false
    const stream = new Readable({
      read() {
        pulled = true
        this.push(Buffer.alloc(16))
        this.push(null)
      },
    })
    const req = Object.assign(stream, {
      method: 'POST',
      url: '/api/auth/sign-in/email',
      headers: { host: 'a.test', 'content-length': String(1_048_576 + 1) },
      socket: {},
    }) as unknown as NodeRequest

    await expectErrorCode(toWebRequest(req), 'PAYLOAD_TOO_LARGE', 413)
    expect(pulled).toBe(false)
  })

  it('enforces maxBodySize while streaming chunks without content-length', async () => {
    let emitted = 0
    const stream = new Readable({
      highWaterMark: 32,
      read() {
        emitted += 1
        this.push(Buffer.alloc(32, 65))
        if (emitted >= 10) this.push(null)
      },
    })
    const req = Object.assign(stream, {
      method: 'POST',
      url: '/api/auth/sign-in/email',
      headers: { host: 'a.test' },
      socket: {},
    }) as unknown as NodeRequest

    await expectErrorCode(toWebRequest(req, { maxBodySize: 64 }), 'PAYLOAD_TOO_LARGE', 413)
    expect(emitted).toBeLessThan(10)
    expect(stream.isPaused()).toBe(true)
  })

  it('enforces maxBodySize on pre-parsed string, Uint8Array and object bodies', async () => {
    const bigString = fakeRequest({ body: 'x'.repeat(65) })
    const bigBytes = fakeRequest({ body: new Uint8Array(65) })
    const bigObject = fakeRequest({ body: { data: 'x'.repeat(65) } })
    const okBytes = fakeRequest({ body: new Uint8Array(64) })

    await expectErrorCode(toWebRequest(bigString, { maxBodySize: 64 }), 'PAYLOAD_TOO_LARGE', 413)
    await expectErrorCode(toWebRequest(bigBytes, { maxBodySize: 64 }), 'PAYLOAD_TOO_LARGE', 413)
    await expectErrorCode(toWebRequest(bigObject, { maxBodySize: 64 }), 'PAYLOAD_TOO_LARGE', 413)
    const ok = await toWebRequest(okBytes, { maxBodySize: 64 })
    expect((await ok.arrayBuffer()).byteLength).toBe(64)
  })

  it('returns HTTP 413 from toNodeHandler on oversized requests without crashing', async () => {
    const base = await listen(createServer(toNodeHandler(makeServer(), { maxBodySize: 128 })))

    const fixed = await fetch(`${base}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: { origin: 'http://app.test', 'content-type': 'application/json' },
      body: JSON.stringify({ pad: 'a'.repeat(256) }),
    })
    const chunkedStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('a'.repeat(80)))
        controller.enqueue(new TextEncoder().encode('b'.repeat(80)))
        controller.close()
      },
    })
    const chunked = await fetch(`${base}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: { origin: 'http://app.test', 'content-type': 'application/json' },
      body: chunkedStream,
      duplex: 'half',
    } as RequestInit)

    expect(fixed.status).toBe(413)
    expect((await fixed.json()).code).toBe('PAYLOAD_TOO_LARGE')
    expect(fixed.headers.get('cache-control')).toBe('no-store')
    expect(fixed.headers.get('x-content-type-options')).toBe('nosniff')
    expect(chunked.status).toBe(413)
    expect((await chunked.json()).code).toBe('PAYLOAD_TOO_LARGE')
  })

  it('does not overwrite content-type to application/json for Uint8Array or Buffer bodies', async () => {
    const withType = fakeRequest({
      headers: { host: 'a.test', 'content-type': 'application/octet-stream' },
      body: Buffer.from([1, 2, 3, 4]),
    })
    const noType = fakeRequest({
      headers: { host: 'a.test' },
      body: new Uint8Array([5, 6, 7]),
    })
    const plainObj = fakeRequest({
      headers: { host: 'a.test' },
      body: { ok: true },
    })

    const reqWithType = await toWebRequest(withType)
    const reqNoType = await toWebRequest(noType)
    const reqObj = await toWebRequest(plainObj)

    expect(reqWithType.headers.get('content-type')).toBe('application/octet-stream')
    expect(reqNoType.headers.get('content-type')).toBeNull()
    expect(reqObj.headers.get('content-type')).toBe('application/json')
  })

  it('rejects invalid maxBodySize options', () => {
    const auth = makeServer()
    expect(() => toNodeHandler(auth, { maxBodySize: 0 })).toThrow(AuthwardError)
    expect(() => toNodeHandler(auth, { maxBodySize: -1 })).toThrow(AuthwardError)
    expect(() => toNodeHandler(auth, { maxBodySize: 1.5 })).toThrow(AuthwardError)
  })

  it('reads rightmost x-forwarded-proto and allowlists only http and https', async () => {
    const cases: readonly [IncomingHttpHeaders, boolean, string][] = [
      [{ host: 'a.test', 'x-forwarded-proto': 'https, http' }, false, 'http://a.test/api/auth/ok'],
      [
        { host: 'a.test', 'x-forwarded-proto': 'http, HTTPS ' },
        false,
        'https://a.test/api/auth/ok',
      ],
      [{ host: 'a.test', 'x-forwarded-proto': 'javascript' }, false, 'http://a.test/api/auth/ok'],
      [{ host: 'a.test', 'x-forwarded-proto': 'http, ftp' }, true, 'https://a.test/api/auth/ok'],
    ]
    for (const [headers, tls, expected] of cases) {
      const req = fakeRequest({ headers, tls })
      expect((await toWebRequest(req, { trustProxy: true })).url).toBe(expected)
    }
  })

  it.each([
    'a.test',
    'localhost:3000',
    '127.0.0.1:8080',
    '[::1]',
    '[::1]:3000',
    '[2001:db8::1]:8443',
  ])('accepts valid host header %s', async (host) => {
    const web = await toWebRequest(fakeRequest({ method: 'GET', headers: { host } }))
    expect(web.url).toBe(`http://${host}/api/auth/ok`)
  })

  it.each([
    '',
    'a.test\r\nX-Injected: 1',
    'a.test\nfoo',
    'a.test\x00',
    'user@evil.test',
    'evil.test/path',
    'evil.test?q=1',
    'evil.test#frag',
    'evil.test\\path',
    'a.test, b.test',
    'a.test:99999',
    'a.test:abc',
    '.a.test',
    'a..test',
  ])('rejects invalid host header %j cleanly with BAD_REQUEST', async (host) => {
    await expectErrorCode(
      toWebRequest(fakeRequest({ method: 'GET', headers: { host } })),
      'BAD_REQUEST',
      400,
    )
  })

  it('returns HTTP 400 from toNodeHandler when host header is invalid', async () => {
    const handler = toNodeHandler(makeServer())
    const req = fakeRequest({ method: 'GET', headers: { host: 'evil.test/inject' } })
    let statusCode = 0
    let body = ''
    const res = {
      set statusCode(code: number) {
        statusCode = code
      },
      setHeader() {},
      end(chunk?: Buffer) {
        body = chunk ? chunk.toString('utf8') : ''
      },
    }
    await handler(req, res as unknown as Parameters<typeof handler>[1])
    expect(statusCode).toBe(400)
    expect(JSON.parse(body).code).toBe('BAD_REQUEST')
  })
})
