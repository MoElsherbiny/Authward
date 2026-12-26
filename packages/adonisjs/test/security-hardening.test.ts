import { createServer, type Server } from 'node:http'
import { type AddressInfo, connect } from 'node:net'
import { AppFactory } from '@adonisjs/core/factories/app'
import { ServerFactory } from '@adonisjs/core/factories/http'
import type { HttpContext } from '@adonisjs/core/http'
import { afterEach, describe, expect, it } from 'vitest'
import { authHandler } from '../src'

const servers: Server[] = []
afterEach(() => {
  for (const server of servers.splice(0)) server.close()
})

async function startCapture(trustProxy = true) {
  const captured: Request[] = []
  const app = new AppFactory().create(new URL('./', import.meta.url))
  await app.init()
  const adonis = new ServerFactory()
    .merge({ app, config: { trustProxy: () => trustProxy } as never })
    .create()
  const router = adonis.getRouter()
  router.any(
    '/api/auth/*',
    authHandler({
      handler: async (request) => {
        captured.push(request)
        return Response.json({ url: request.url })
      },
      api: {},
    }),
  )
  await adonis.boot()
  const server = createServer((req, res) => adonis.handle(req, res))
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return { port: (server.address() as AddressInfo).port, captured }
}

function sendRaw(port: number, payload: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = connect(port, '127.0.0.1', () => socket.write(payload))
    let response = ''
    socket.on('data', (chunk) => {
      response += chunk.toString('utf8')
    })
    socket.on('end', () => resolve(response))
    socket.on('error', reject)
  })
}

describe('@authward/adonisjs security hardening', () => {
  it('ignores X-Forwarded-Host under trustProxy and uses validated Host header', async () => {
    const { port, captured } = await startCapture(true)
    const raw = await sendRaw(
      port,
      'GET /api/auth/ok HTTP/1.1\r\nHost: app.test\r\nX-Forwarded-Host: evil.test\r\nConnection: close\r\n\r\n',
    )

    expect(raw).toContain('HTTP/1.1 200')
    expect(captured).toHaveLength(1)
    expect(captured[0]?.url).toBe('http://app.test/api/auth/ok')
  })

  it('rejects route-path injection and origin spoofing in Host with 400 BAD_REQUEST', async () => {
    const { port, captured } = await startCapture(true)

    const injected = await sendRaw(
      port,
      'POST /api/auth/ok HTTP/1.1\r\nHost: localhost/api/auth/admin/ban-user?x=\r\nContent-Length: 0\r\nConnection: close\r\n\r\n',
    )
    const userinfo = await sendRaw(
      port,
      'GET /api/auth/ok HTTP/1.1\r\nHost: victim.com@evil.com\r\nConnection: close\r\n\r\n',
    )

    expect(injected).toContain('HTTP/1.1 400')
    expect(injected).toContain('BAD_REQUEST')
    expect(userinfo).toContain('HTTP/1.1 400')
    expect(userinfo).toContain('BAD_REQUEST')
    expect(captured).toHaveLength(0)
  })

  it('rejects forbidden methods TRACE and TRACK with 405 METHOD_NOT_ALLOWED instead of 500', async () => {
    const captured: Request[] = []
    const handler = authHandler({
      handler: async (request) => {
        captured.push(request)
        return Response.json({ ok: true })
      },
      api: {},
    })

    for (const method of ['TRACE', 'TRACK', 'CONNECT']) {
      let status = 0
      let sentBody: unknown
      const ctx = {
        request: {
          method: () => method,
          protocol: () => 'http',
          headers: () => ({ host: 'app.test' }),
          header: (name: string) => (name === 'host' ? 'app.test' : undefined),
          url: () => '/api/auth/ok',
          raw: () => null,
          request: { url: '/api/auth/ok', headers: { host: 'app.test' }, socket: {} },
        },
        response: {
          status: (code: number) => {
            status = code
          },
          header: () => undefined,
          append: () => undefined,
          send: (body: unknown) => {
            sentBody = body
          },
        },
      } as unknown as HttpContext

      await handler(ctx)

      expect(status).toBe(405)
      expect(JSON.parse(Buffer.from(sentBody as Uint8Array).toString('utf8')).code).toBe(
        'METHOD_NOT_ALLOWED',
      )
    }
    expect(captured).toHaveLength(0)
  })

  it('applies rewritten contentType and removes stale content-length on transformed bodies', async () => {
    const captured: Request[] = []
    const handler = authHandler({
      handler: async (request) => {
        captured.push(request)
        return Response.json({ ok: true })
      },
      api: {},
    })

    const ctx = {
      request: {
        method: () => 'POST',
        protocol: () => 'https',
        headers: () => ({
          host: 'app.test',
          'content-type': 'application/x-www-form-urlencoded; charset=utf-8',
          'content-length': '999',
        }),
        header: (name: string) => (name === 'host' ? 'app.test' : undefined),
        url: () => '/api/auth/sign-in/email',
        raw: () => null,
        request: {
          method: 'POST',
          url: '/api/auth/sign-in/email',
          headers: {
            host: 'app.test',
            'content-type': 'application/x-www-form-urlencoded; charset=utf-8',
            'content-length': '999',
          },
          body: { email: 'ada@example.com' },
          socket: {},
        },
      },
      response: {
        status: () => undefined,
        header: () => undefined,
        append: () => undefined,
        send: () => undefined,
      },
    } as unknown as HttpContext

    await handler(ctx)

    expect(captured).toHaveLength(1)
    expect(captured[0]?.headers.get('content-type')).toBe('application/x-www-form-urlencoded')
    expect(captured[0]?.headers.get('content-length')).toBeNull()
    expect(await captured[0]?.text()).toBe('email=ada%40example.com')
  })
})
