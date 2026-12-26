import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { admin } from '../src/admin/plugin'
import { oneTimeToken } from '../src/one-time-token/plugin'
import { Browser, pluginAuth, signedUp } from './fixtures/harness'

type Data = { session: { id: string }; user: { id: string; email: string } }
type Auth = ReturnType<typeof pluginAuth>['auth']

function setup(options: Parameters<typeof oneTimeToken>[0] = {}) {
  return pluginAuth([oneTimeToken(options), admin()])
}

async function tokenFrom(browser: Browser) {
  return browser.json<{ token: string; expiresAt: string }>('/one-time-token/generate', {
    post: true,
  })
}

async function redeem(auth: Auth, token: string) {
  const other = new Browser(auth)
  const res = await other.json<Data>('/one-time-token/verify', { body: { token } })
  return { ...res, browser: other }
}

async function sessionOf(browser: Browser) {
  return (await browser.json<Data | null>('/get-session')).data
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-21T10:00:00Z'))
})
afterEach(() => vi.useRealTimers())

describe('one-time token', () => {
  it('needs a signed-in session to make a token', async () => {
    // Arrange
    const { auth } = setup()

    // Act
    const res = await tokenFrom(new Browser(auth))

    // Assert
    expect(res.status).toBe(401)
  })

  it('gives another browser a new session of its own for the same user', async () => {
    // Arrange
    const { auth, events } = setup()
    const desktop = await signedUp(auth)
    const { data } = await tokenFrom(desktop)

    // Act
    const res = await redeem(auth, data.token)

    // Assert
    const source = await sessionOf(desktop)
    expect(res.status).toBe(200)
    expect(res.data.user.email).toBe('ada@example.com')
    expect(res.data.session.id).not.toBe(source?.session.id)
    expect((await sessionOf(res.browser))?.user.email).toBe('ada@example.com')
    expect(events.map((e) => e.type)).toEqual(
      expect.arrayContaining(['sign-in.succeeded', 'one-time-token.used']),
    )
  })

  it('stores only a hash and works only once', async () => {
    // Arrange
    const { auth } = setup()
    const { data } = await tokenFrom(await signedUp(auth))
    const context = await auth.$context
    const rows = await context.store.findMany<{ valueHash: string }>('verification', {})

    // Act
    const first = await redeem(auth, data.token)
    const second = await redeem(auth, data.token)

    // Assert
    expect(rows.some((row) => row.valueHash === data.token)).toBe(false)
    expect(first.status).toBe(200)
    expect(second.status).toBe(400)
  })

  it('stops working after it expires', async () => {
    // Arrange
    const { auth } = setup({ expiresIn: 60 })
    const { data } = await tokenFrom(await signedUp(auth))
    vi.advanceTimersByTime(61_000)

    // Act
    const res = await redeem(auth, data.token)

    // Assert
    expect(res.status).toBe(400)
  })

  it('is refused once the session it came from has signed out', async () => {
    // Arrange
    const { auth } = setup()
    const desktop = await signedUp(auth)
    const { data } = await tokenFrom(desktop)
    await desktop.call('/sign-out', { post: true })

    // Act
    const res = await redeem(auth, data.token)

    // Assert
    expect(res.status).toBe(400)
  })

  it('is refused for a banned user', async () => {
    // Arrange
    const { auth } = setup()
    const desktop = await signedUp(auth)
    const { data } = await tokenFrom(desktop)
    const user = await sessionOf(desktop)
    const context = await auth.$context
    await context.store.update('user', [{ field: 'id', value: user?.user.id ?? '' }], {
      banned: true,
    })

    // Act
    const res = await redeem(auth, data.token)

    // Assert
    expect(res.status).toBe(400)
  })

  it('refuses a session an admin started as the user', async () => {
    // Arrange
    const { auth } = setup()
    const desktop = await signedUp(auth)
    const current = await sessionOf(desktop)
    const context = await auth.$context
    await context.store.create('impersonation', {
      sessionId: current?.session.id,
      adminId: 'admin-1',
      userId: current?.user.id,
      expiresAt: new Date(Date.now() + 60_000),
    })

    // Act
    const res = await tokenFrom(desktop)

    // Assert
    expect(res.status).toBe(403)
  })

  it('makes tokens only on the server when asked to', async () => {
    // Arrange
    const { auth } = setup({ serverOnly: true })
    const desktop = await signedUp(auth)

    // Act
    const res = await tokenFrom(desktop)

    // Assert
    expect(res.status).toBe(404)
  })

  it('refuses a made-up or oversized token', async () => {
    // Arrange
    const { auth } = setup()

    // Act
    const madeUp = await redeem(auth, 'not-a-real-token')
    const oversized = await redeem(auth, 'a'.repeat(300))

    // Assert
    expect(madeUp.status).toBe(400)
    expect(oversized.status).toBe(400)
  })

  it('checks its options at startup', () => {
    // Arrange
    const bad = [29, 901, 60.5]

    // Act
    const attempts = bad.map((expiresIn) => () => oneTimeToken({ expiresIn }))

    // Assert
    for (const attempt of attempts) expect(attempt).toThrow(/expiresIn/)
  })
})
