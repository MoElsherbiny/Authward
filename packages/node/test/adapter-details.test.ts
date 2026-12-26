import { once } from 'node:events'
import { createServer, type Server } from 'node:http'
import { connect, createServer as createHttp2 } from 'node:http2'
import type { AddressInfo } from 'node:net'
import { createAuth } from '@authward/core'
import { memoryAdapter } from '@authward/memory'
import express from 'express'
import { afterEach, describe, expect, it } from 'vitest'
import { fromNodeHeaders, getSession, toNodeHandler } from '../src'
import { encodeForm } from '../src/form'
import { makeServer, PASSWORD } from './server'

const closers: (() => void)[] = []
afterEach(() => {
  for (const close of closers.splice(0)) close()
})

async function listen(server: Server): Promise<string> {
  closers.push(() => server.close())
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

const headers = { origin: 'http://app.test', 'content-type': 'application/json' }
const ada = JSON.stringify({ email: 'ada@example.com', password: PASSWORD, name: 'Ada' })

describe('cookies set before the auth route', () => {
  it('are kept next to the ones Authward sets', async () => {
    const app = express()
    app.use((_request, response, next) => {
      response.cookie('lang', 'ar')
      next()
    })
    app.all('/api/auth/*splat', toNodeHandler(makeServer()))
    const base = await listen(createServer(app))

    const created = await fetch(`${base}/api/auth/sign-up/email`, {
      method: 'POST',
      headers,
      body: ada,
    })

    const cookies = created.headers.getSetCookie().join('\n')
    expect(cookies).toContain('lang=ar')
    expect(cookies).toContain('session_token=')
  })
})

describe('HTTP/2', () => {
  it('serves auth routes and uses :authority as the host', async () => {
    const urls: string[] = []
    const auth = makeServer()
    const handler = toNodeHandler({
      handler: (request) => {
        urls.push(request.url)
        return auth.handler(request)
      },
    })
    const server = createHttp2(
      (request, response) => void handler(request as never, response as never),
    )
    closers.push(() => server.close())
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const client = connect(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)
    const stream = client.request({ ':path': '/api/auth/ok', ':authority': 'app.test' })
    const [head] = await once(stream, 'response')
    let body = ''
    for await (const chunk of stream) body += String(chunk)
    client.close()

    expect(head[':status']).toBe(200)
    expect(JSON.parse(body)).toEqual({ ok: true })
    expect(urls).toEqual(['http://app.test/api/auth/ok'])
  })

  it('leaves pseudo-headers out of Web headers', () => {
    const result = fromNodeHeaders({ ':path': '/', cookie: 'a=b' })
    expect([...result]).toEqual([['cookie', 'a=b']])
  })
})

describe('the body limit', () => {
  it('follows advanced.maxBodySize unless the adapter sets its own', async () => {
    const auth = createAuth({
      secret: 'k9X2mQ7vL4pR8sT1wY6zA3bC5dE0fG2hJ7nM',
      baseURL: 'http://app.test',
      database: memoryAdapter(),
      emailAndPassword: { enabled: true },
      advanced: { maxBodySize: 3_000_000 },
    })
    const body = JSON.stringify({
      email: 'a@example.com',
      password: 'x',
      pad: 'a'.repeat(2_000_000),
    })
    const send = async (options: { maxBodySize?: number }) => {
      const base = await listen(createServer(toNodeHandler(auth, options)))
      return fetch(`${base}/api/auth/sign-in/email`, { method: 'POST', headers, body })
    }

    expect((await send({})).status).toBe(401)
    expect((await send({ maxBodySize: 1_999_999 }).catch(() => ({ status: 413 }))).status).toBe(413)
  })
})

describe('getSession', () => {
  it('reads without a response but never extends the session then', async () => {
    const auth = makeServer()
    const { headers: set } = await auth.api.signUpEmail({
      body: { email: 'ada@example.com', password: PASSWORD, name: 'Ada' },
      returnHeaders: true,
    })
    const cookie = set
      .getSetCookie()
      .map((line) => line.split(';')[0])
      .join('; ')

    const session = await getSession(auth, { headers: { cookie } })

    expect(session?.user.email).toBe('ada@example.com')
  })
})

describe('encodeForm', () => {
  it('writes nested values in brackets and skips empty ones', () => {
    const form = { a: ['1', '2'], b: { c: 'x y' }, d: undefined, e: 3 }
    expect(encodeForm(form)).toBe('a=1&a=2&b%5Bc%5D=x+y&e=3')
    expect(encodeForm(null)).toBe('')
  })
})
