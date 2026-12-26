import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { fromNodeHeaders, writeWebResponse } from '@authward/node'
import { afterEach, describe, expect, it } from 'vitest'
import {
  type AuthContextValues,
  authContext,
  forwardCookies,
  getSession,
  nuxtHandler,
} from '../src'
import { BASE, makeServer, PASSWORD } from './server'

type Auth = ReturnType<typeof makeServer>

/** h3 2 (Nuxt 5) and h3 1 (Nuxt 3 and 4) event shapes, so the handlers are checked against both. */
type H3v2Event = {
  req: Request
  res: { status?: number; headers: Headers }
  url: URL
  context: Record<string, unknown>
}
type H3v1Event = {
  node: { req: IncomingMessage; res: ServerResponse }
  web?: { request?: Request; url?: URL }
  context: Record<string, unknown>
  path: string
  headers: Headers
  method: string
}
const defineV2 = <R>(handler: (event: H3v2Event) => R) => handler
const defineV1 = <R>(handler: (event: H3v1Event) => R) => handler

function v2(path: string, init: RequestInit = {}): H3v2Event {
  const req = new Request(`${BASE}${path}`, init)
  return { req, res: { headers: new Headers() }, url: new URL(req.url), context: {} }
}

async function signUp(auth: Auth): Promise<string> {
  const response = await auth.handler(
    new Request(`${BASE}/api/auth/sign-up/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: BASE },
      body: JSON.stringify({ email: 'ada@example.com', password: PASSWORD, name: 'Ada' }),
    }),
  )
  return response.headers
    .getSetCookie()
    .map((line) => line.split(';')[0])
    .join('; ')
}

const servers: Server[] = []
afterEach(() => {
  for (const server of servers.splice(0)) server.close()
})

/** A Node server that builds an h3 1 event, like Nitro's Node preset. */
async function listenV1(
  handle: (event: H3v1Event) => Promise<Response | undefined>,
): Promise<string> {
  const server = createServer(async (req, res) => {
    const event: H3v1Event = {
      node: { req, res },
      context: {},
      path: req.url ?? '/',
      headers: fromNodeHeaders(req.headers),
      method: req.method ?? 'GET',
    }
    const response = await handle(event)
    await writeWebResponse(res, response ?? Response.json(event.context))
  })
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

describe('nuxtHandler', () => {
  it('serves the auth routes on h3 2', async () => {
    // Arrange
    const handler = defineV2(nuxtHandler(makeServer()))

    // Act
    const response = await handler(v2('/api/auth/ok'))

    // Assert
    expect(response.status).toBe(200)
  })

  it('reads the Node request body on h3 1 and keeps every cookie', async () => {
    // Arrange
    const handler = defineV1(nuxtHandler(makeServer()))
    const url = await listenV1(handler)

    // Act
    const response = await fetch(`${url}/api/auth/sign-up/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: BASE },
      body: JSON.stringify({ email: 'ada@example.com', password: PASSWORD, name: 'Ada' }),
    })

    // Assert
    expect(response.status).toBe(200)
    expect(response.headers.getSetCookie().join(';')).toContain('authward.session_token=')
  })

  it('refuses an event with no request at all', async () => {
    // Arrange, Act, Assert
    await expect(nuxtHandler(makeServer())({ context: {} })).rejects.toThrow(/no request/)
  })
})

describe('authContext', () => {
  it('puts the signed-in user on event.context on h3 2', async () => {
    // Arrange
    const auth = makeServer()
    const cookie = await signUp(auth)
    const event = v2('/dashboard?tab=1', { headers: { cookie } })

    // Act
    const result = await defineV2(authContext(auth))(event)

    // Assert
    const context = event.context as unknown as AuthContextValues<typeof auth.options>
    expect(result).toBeUndefined()
    expect(context.user?.email).toBe('ada@example.com')
  })

  it('sets null for a forged cookie on h3 1 and skips the auth routes', async () => {
    // Arrange
    const middleware = defineV1(authContext(makeServer()))
    const url = await listenV1(async (event) => {
      await middleware(event)
      return undefined
    })
    const headers = { cookie: 'authward.session_token=forged.value' }

    // Act
    const page = await (await fetch(`${url}/dashboard`, { headers })).json()
    const auth = await (await fetch(`${url}/api/auth/get-session`, { headers })).json()

    // Assert
    expect(page).toEqual({ user: null, session: null })
    expect(auth).toEqual({})
  })
})

describe('getSession and forwardCookies', () => {
  it('reads the session and copies sign-in cookies onto an h3 2 response', async () => {
    // Arrange
    const auth = makeServer()
    const cookie = await signUp(auth)
    const event = v2('/api/login', { method: 'POST' })
    const signIn = await auth.api.signInEmail({
      body: { email: 'ada@example.com', password: PASSWORD },
      headers: new Headers({ origin: BASE }),
      asResponse: true,
    })

    // Act
    const data = await getSession(auth, v2('/', { headers: { cookie } }))
    forwardCookies(event, signIn)

    // Assert
    expect(data?.user.name).toBe('Ada')
    expect(event.res.headers.getSetCookie().join(';')).toContain('authward.session_token=')
  })

  it('adds to cookies already set on an h3 1 response', async () => {
    // Arrange
    const headers: Record<string, string | string[]> = { 'set-cookie': 'theme=dark' }
    const res = {
      getHeader: (name: string) => headers[name],
      setHeader: (name: string, value: string | string[]) => {
        headers[name] = value
      },
    }
    const response = new Response(null, { headers: [['set-cookie', 'a=1; Path=/']] })

    // Act
    forwardCookies({ node: { req: {}, res }, context: {} }, response)

    // Assert
    expect(headers['set-cookie']).toEqual(['theme=dark', 'a=1; Path=/'])
  })
})
