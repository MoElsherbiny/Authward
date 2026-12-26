import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { authMiddleware, type SolidEvent } from '../src'
import { BASE, makeServer, PASSWORD } from './server'

const SESSION_COOKIE = 'authward.session_token='

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 0, 1) })
})
afterEach(() => {
  vi.useRealTimers()
})

/** The middleware, and an event of a visitor whose session is a day old, so due to be extended. */
async function dueVisit(path = '/account') {
  const auth = makeServer()
  const { headers } = await auth.api.signUpEmail({
    body: { email: 'ada@example.com', password: PASSWORD, name: 'Ada' },
    returnHeaders: true,
  })
  const cookie = headers
    .getSetCookie()
    .map((line) => line.split(';')[0])
    .join('; ')
  vi.setSystemTime(Date.UTC(2026, 0, 2, 1))
  const event: SolidEvent = {
    request: new Request(`${BASE}${path}`, { headers: { cookie } }),
    locals: {},
    response: { headers: new Headers() },
  }
  return { middleware: authMiddleware(auth), event }
}

const sessionLines = (headers: Headers): string[] =>
  headers.getSetCookie().filter((line) => line.startsWith(SESSION_COOKIE))

describe('authMiddleware onBeforeResponse', () => {
  it('sends the new cookie of an extended session with a rendered page', async () => {
    // Arrange
    const { middleware, event } = await dueVisit()
    await middleware.onRequest(event)

    // Act
    const replaced = middleware.onBeforeResponse(event, { body: '<html></html>' })

    // Assert
    expect(replaced).toBeUndefined()
    expect(sessionLines(event.response.headers)).toHaveLength(1)
    expect(sessionLines(event.response.headers)[0]).toContain('Max-Age=604800')
  })

  it('adds the new cookie to a Response a route returned, and keeps its body and status', async () => {
    // Arrange
    const { middleware, event } = await dueVisit()
    await middleware.onRequest(event)
    const body = Response.json({ saved: true }, { status: 201 })

    // Act
    const response = middleware.onBeforeResponse(event, { body })

    // Assert
    expect(response?.status).toBe(201)
    expect(await response?.json()).toEqual({ saved: true })
    expect(sessionLines(response?.headers ?? new Headers())).toHaveLength(1)
    expect(event.response.headers.getSetCookie()).toEqual([])
  })

  it('lets a sign-out by the route win over the extended session', async () => {
    // Arrange
    const { middleware, event } = await dueVisit()
    await middleware.onRequest(event)
    const signedOut = `${SESSION_COOKIE}; Path=/; Max-Age=0`
    event.response.headers.append('set-cookie', signedOut)

    // Act
    middleware.onBeforeResponse(event, { body: undefined })

    // Assert
    expect(sessionLines(event.response.headers)).toEqual([signedOut])
  })

  it('adds nothing on an auth route, whose handler sets its own cookies', async () => {
    // Arrange
    const { middleware, event } = await dueVisit('/api/auth/get-session')
    await middleware.onRequest(event)

    // Act
    const replaced = middleware.onBeforeResponse(event, {})

    // Assert
    expect(replaced).toBeUndefined()
    expect(event.response.headers.getSetCookie()).toEqual([])
  })
})
