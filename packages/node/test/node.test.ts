import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import express from 'express'
import { afterEach, describe, expect, it } from 'vitest'
import { fromNodeHeaders, toNodeHandler, toWebRequest } from '../src'
import { makeServer, PASSWORD } from './server'

const servers: Server[] = []
afterEach(() => {
  for (const server of servers.splice(0)) server.close()
})

async function listen(server: Server): Promise<string> {
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

async function signUpFlow(base: string) {
  const headers = { origin: 'http://app.test', 'content-type': 'application/json' }
  const body = JSON.stringify({ email: 'ada@example.com', password: PASSWORD, name: 'Ada' })
  const created = await fetch(`${base}/api/auth/sign-up/email`, { method: 'POST', headers, body })
  const cookie = created.headers
    .getSetCookie()
    .map((line) => line.split(';')[0])
    .join('; ')
  const session = await fetch(`${base}/api/auth/get-session`, { headers: { cookie } })
  return { created, cookies: created.headers.getSetCookie(), session: await session.json() }
}

describe('@authward/node', () => {
  it('serves auth routes from node:http with every cookie kept', async () => {
    // Arrange
    const base = await listen(createServer(toNodeHandler(makeServer())))

    // Act
    const { created, cookies, session } = await signUpFlow(base)

    // Assert
    expect(created.status).toBe(200)
    expect(cookies.length).toBeGreaterThan(0)
    expect(session.user.email).toBe('ada@example.com')
  })

  it('works in Express after express.json() has read the body', async () => {
    // Arrange
    const app = express()
    app.use(express.json())
    app.all('/api/auth/*splat', toNodeHandler(makeServer()))
    const base = await listen(createServer(app))

    // Act
    const { created, session } = await signUpFlow(base)

    // Assert
    expect(created.status).toBe(200)
    expect(session.user.name).toBe('Ada')
  })

  it('copies repeated headers and trusts the proxy protocol only when asked', async () => {
    // Arrange
    const request = Object.assign(Object.create(null), {
      method: 'POST',
      url: '/x',
      headers: { host: 'a.test', 'x-forwarded-proto': 'https', 'x-many': ['1', '2'] },
      body: 'raw',
      socket: {},
    })

    // Act
    const trusted = await toWebRequest(request, { trustProxy: true })
    const untrusted = await toWebRequest(request)
    const headers = fromNodeHeaders({ 'x-many': ['1', '2'], skipped: undefined })

    // Assert
    expect(trusted.url).toBe('https://a.test/x')
    expect(untrusted.url).toBe('http://a.test/x')
    expect(await trusted.text()).toBe('raw')
    expect(headers.get('x-many')).toBe('1, 2')
  })
})
