import { AuthwardError, clientIpOf } from '@authward/core'
import Fastify, { type FastifyRequest } from 'fastify'
import { describe, expect, it } from 'vitest'
import { authwardFastify, toWebRequest } from '../src'
import { makeServer } from './server'

function fakeFastifyRequest(overrides: Partial<Record<string, unknown>> = {}): FastifyRequest {
  return {
    url: '/api/auth/ok',
    protocol: 'http',
    host: 'app.test',
    hostname: 'app.test',
    ip: '127.0.0.1',
    method: 'GET',
    headers: { host: 'app.test' },
    socket: { remoteAddress: '127.0.0.1' },
    ...overrides,
  } as unknown as FastifyRequest
}

describe('@authward/fastify security hardening', () => {
  it('validates Host / :authority and rejects route-path injection and origin spoofing', async () => {
    const seenUrls: string[] = []
    const app = Fastify({ trustProxy: true })
    await app.register(authwardFastify, {
      auth: {
        handler: async (request) => {
          seenUrls.push(request.url)
          return Response.json({ ok: true })
        },
      },
    })

    const injected = await app.inject({
      method: 'POST',
      url: '/api/auth/ok',
      headers: { host: 'localhost/api/auth/admin/ban-user?x=' },
    })
    const userinfo = await app.inject({
      method: 'GET',
      url: '/api/auth/ok',
      headers: { host: 'victim.com@evil.com' },
    })
    const forwarded = await app.inject({
      method: 'GET',
      url: '/api/auth/ok',
      headers: { host: 'app.test', 'x-forwarded-host': 'evil.com' },
    })

    expect(injected.statusCode).toBe(400)
    expect(injected.json().code).toBe('BAD_REQUEST')
    expect(userinfo.statusCode).toBe(400)
    expect(forwarded.statusCode).toBe(200)
    expect(seenUrls).toEqual(['http://app.test/api/auth/ok'])
    await app.close()
  })

  it('ignores spoofed request.host / X-Forwarded-Host and uses :authority when Host is absent', () => {
    const withAuthority = toWebRequest(
      fakeFastifyRequest({
        protocol: 'https',
        host: 'spoofed.evil',
        headers: { ':authority': 'real.example:8443', 'x-forwarded-host': 'spoofed.evil' },
      }),
    )
    expect(withAuthority.url).toBe('https://real.example:8443/api/auth/ok')

    for (const badHost of [
      '',
      'localhost/api/auth/admin?x=',
      'victim.com@evil.com',
      'evil.com\\path',
      ['a.test', 'b.test'],
    ]) {
      expect(() => toWebRequest(fakeFastifyRequest({ headers: { host: badHost } }))).toThrow(
        AuthwardError,
      )
    }
  })

  it('rejects malformed URLs, backslash tricks, and keeps protocol-relative URLs on validated host', () => {
    const protoRelative = toWebRequest(fakeFastifyRequest({ url: '//evil.com/api/auth/ok' }))
    expect(new URL(protoRelative.url).origin).toBe('http://app.test')

    for (const badUrl of ['/\\evil.com', '\\\\evil.com/ok', 'http://[', '/ok\r\n']) {
      expect(() => toWebRequest(fakeFastifyRequest({ url: badUrl }))).toThrow(AuthwardError)
    }
  })

  it('rejects forbidden HTTP methods CONNECT, TRACE, and TRACK with METHOD_NOT_ALLOWED', () => {
    for (const method of ['CONNECT', 'TRACE', 'TRACK', 'trace']) {
      try {
        toWebRequest(fakeFastifyRequest({ method }))
        expect.unreachable(`Expected METHOD_NOT_ALLOWED for ${method}`)
      } catch (error) {
        expect(error).toBeInstanceOf(AuthwardError)
        expect((error as AuthwardError).code).toBe('METHOD_NOT_ALLOWED')
        expect((error as AuthwardError).status).toBe(405)
      }
    }
  })

  it('uses socket.remoteAddress instead of request.ip for setConnectionAddress', () => {
    const spoofedBehindPrivateProxy = toWebRequest(
      fakeFastifyRequest({
        ip: '203.0.113.99',
        socket: { remoteAddress: '127.0.0.1' },
      }),
    )
    const directPublicSocket = toWebRequest(
      fakeFastifyRequest({
        ip: '203.0.113.99',
        socket: { remoteAddress: '198.51.100.7' },
      }),
    )

    const ipOf = (request: Request) =>
      clientIpOf({
        request,
        context: { resolved: { ipAddressHeaders: [], trustedProxies: 1 } } as never,
      })

    expect(ipOf(spoofedBehindPrivateProxy)).toBeNull()
    expect(ipOf(directPublicSocket)).toBe('198.51.100.7')
  })

  it('returns 400 from Fastify plugin on bad Host header against real Authward instance', async () => {
    const app = Fastify({ trustProxy: true })
    await app.register(authwardFastify, { auth: makeServer() })

    const res = await app.inject({
      method: 'GET',
      url: '/api/auth/ok',
      headers: { host: 'evil.test/inject' },
    })

    expect(res.statusCode).toBe(400)
    expect(res.json().code).toBe('BAD_REQUEST')
    await app.close()
  })
})
