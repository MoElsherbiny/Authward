import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { AppFactory } from '@adonisjs/core/factories/app'
import { BodyParserMiddlewareFactory } from '@adonisjs/core/factories/bodyparser'
import { ServerFactory } from '@adonisjs/core/factories/http'
import type { HttpContext } from '@adonisjs/core/http'
import { AuthwardError } from '@authward/core'
import { afterEach, describe, expect, it } from 'vitest'
import { authHandler } from '../src'
import { makeServer, PASSWORD } from './server'

const servers: Server[] = []
afterEach(() => {
  for (const server of servers.splice(0)) server.close()
})

async function start(withBodyParser: boolean, maxBodySize?: number): Promise<string> {
  const auth = makeServer()
  const app = new AppFactory().create(new URL('./', import.meta.url))
  await app.init()
  const adonis = new ServerFactory().merge({ app }).create()
  const router = adonis.getRouter()
  const bodyParser = new BodyParserMiddlewareFactory().create()
  const handler = maxBodySize === undefined ? authHandler(auth) : authHandler(auth, { maxBodySize })
  const route = router.any('/api/auth/*', handler)
  if (withBodyParser) route.use((ctx: HttpContext, next) => bodyParser.handle(ctx, next))
  await adonis.boot()
  const server = createServer((req, res) => adonis.handle(req, res))
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

const headers = { origin: 'http://app.test', 'content-type': 'application/json' }

describe('@authward/adonisjs body size limit', () => {
  it.each([false, true])(
    'rejects oversized body with HTTP 413 (body parser: %s)',
    async (parsed) => {
      const base = await start(parsed, 128)

      const oversized = await fetch(`${base}/api/auth/sign-in/email`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ email: 'ada@example.com', password: 'x'.repeat(200) }),
      })

      expect(oversized.status).toBe(413)
      expect((await oversized.json()).code).toBe('PAYLOAD_TOO_LARGE')
    },
  )

  it('rejects bodies exceeding the default 1 MiB limit with HTTP 413', async () => {
    const base = await start(false)
    const oversized = await fetch(`${base}/api/auth/sign-in/email`, {
      method: 'POST',
      headers,
      body: 'a'.repeat(1_048_576 + 1),
    })

    expect(oversized.status).toBe(413)
    expect((await oversized.json()).code).toBe('PAYLOAD_TOO_LARGE')
  })

  it('rejects chunked streaming bodies exceeding maxBodySize early with HTTP 413', async () => {
    const base = await start(false, 128)
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('a'.repeat(80)))
        controller.enqueue(new TextEncoder().encode('b'.repeat(80)))
        controller.close()
      },
    })

    const response = await fetch(`${base}/api/auth/sign-in/email`, {
      method: 'POST',
      headers,
      body: stream,
      duplex: 'half',
    } as RequestInit)

    expect(response.status).toBe(413)
    expect((await response.json()).code).toBe('PAYLOAD_TOO_LARGE')
  })

  it('still accepts normal bodies within maxBodySize', async () => {
    const base = await start(false, 1024)
    const response = await fetch(`${base}/api/auth/sign-up/email`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ email: 'ada@example.com', password: PASSWORD, name: 'Ada' }),
    })

    expect(response.status).toBe(200)
  })

  it('rejects invalid maxBodySize options', () => {
    const auth = makeServer()
    expect(() => authHandler(auth, { maxBodySize: 0 })).toThrow(AuthwardError)
    expect(() => authHandler(auth, { maxBodySize: -10 })).toThrow(AuthwardError)
    expect(() => authHandler(auth, { maxBodySize: 1.5 })).toThrow(AuthwardError)
  })
})
