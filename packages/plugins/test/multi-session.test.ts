import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { multiSession } from '../src/multi-session/plugin'
import { BASE, Browser, PASSWORD, pluginAuth } from './fixtures/harness'

type Data = { session: { id: string }; user: { email: string } }
type Auth = ReturnType<typeof pluginAuth>['auth']

function setup(options: Parameters<typeof multiSession>[0] = {}) {
  return pluginAuth([multiSession(options)])
}

/** Signs up a new user in the browser. */
async function join(browser: Browser, name: string) {
  const email = `${name.toLowerCase()}@example.com`
  await browser.call('/sign-up/email', { body: { name, email, password: PASSWORD } })
  return email
}

async function held(browser: Browser) {
  return (await browser.json<{ sessions: Data[] }>('/multi-session/list-device-sessions')).data
    .sessions
}

async function current(browser: Browser) {
  return (await browser.json<Data | null>('/get-session')).data
}

async function browserWith(auth: Auth, ...names: string[]) {
  const browser = new Browser(auth)
  for (const name of names) await join(browser, name)
  return browser
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-21T10:00:00Z'))
})
afterEach(() => vi.useRealTimers())

describe('multi-session', () => {
  it('keeps every account signed in on one browser, the newest one active', async () => {
    // Arrange
    const { auth } = setup()

    // Act
    const browser = await browserWith(auth, 'Ada', 'Grace')

    // Assert
    expect((await held(browser)).map((s) => s.user.email).sort()).toEqual([
      'ada@example.com',
      'grace@example.com',
    ])
    expect((await current(browser))?.user.email).toBe('grace@example.com')
  })

  it('switches the active account to another one this browser holds', async () => {
    // Arrange
    const { auth, events } = setup()
    const browser = await browserWith(auth, 'Ada', 'Grace')
    const ada = (await held(browser)).find((s) => s.user.email === 'ada@example.com')

    // Act
    const res = await browser.json<Data>('/multi-session/set-active', {
      body: { sessionId: ada?.session.id },
    })

    // Assert
    expect(res.status).toBe(200)
    expect((await current(browser))?.user.email).toBe('ada@example.com')
    expect(events.map((e) => e.type)).toContain('session.switched')
  })

  it("refuses another browser's session id, even a live one", async () => {
    // Arrange
    const { auth } = setup()
    const victim = await browserWith(auth, 'Ada')
    const attacker = await browserWith(auth, 'Mallory')
    const target = (await held(victim))[0]?.session.id

    // Act
    const switched = await attacker.call('/multi-session/set-active', {
      body: { sessionId: target },
    })
    const revoked = await attacker.call('/multi-session/revoke', { body: { sessionId: target } })

    // Assert
    expect(switched.status).toBe(404)
    expect(revoked.status).toBe(404)
    expect((await current(victim))?.user.email).toBe('ada@example.com')
    expect((await current(attacker))?.user.email).toBe('mallory@example.com')
  })

  it('revokes an inactive account and keeps the active one', async () => {
    // Arrange
    const { auth } = setup()
    const browser = await browserWith(auth, 'Ada', 'Grace')
    const ada = (await held(browser)).find((s) => s.user.email === 'ada@example.com')

    // Act
    const res = await browser.call('/multi-session/revoke', {
      body: { sessionId: ada?.session.id },
    })

    // Assert
    expect(res.status).toBe(200)
    expect((await held(browser)).map((s) => s.user.email)).toEqual(['grace@example.com'])
    expect((await current(browser))?.user.email).toBe('grace@example.com')
  })

  it('moves to another account when the active one is revoked, then signs out', async () => {
    // Arrange
    const { auth } = setup()
    const browser = await browserWith(auth, 'Ada', 'Grace')
    const grace = (await held(browser)).find((s) => s.user.email === 'grace@example.com')
    const ada = (await held(browser)).find((s) => s.user.email === 'ada@example.com')

    // Act
    await browser.call('/multi-session/revoke', { body: { sessionId: grace?.session.id } })
    const afterFirst = await current(browser)
    await browser.call('/multi-session/revoke', { body: { sessionId: ada?.session.id } })

    // Assert
    expect(afterFirst?.user.email).toBe('ada@example.com')
    expect(await current(browser)).toBeNull()
    expect(browser.has('session_token')).toBe(false)
  })

  it('ends every session of the browser on sign-out', async () => {
    // Arrange
    const { auth } = setup()
    const browser = await browserWith(auth, 'Ada', 'Grace')
    const stolen = new Browser(auth)
    for (const [name, value] of browser.cookies) stolen.cookies.set(name, value)

    // Act
    await browser.call('/sign-out', { post: true })

    // Assert
    expect(browser.cookies.size).toBe(0)
    expect(await held(stolen)).toEqual([])
  })

  it('stops adding accounts at the limit and keeps one session per user', async () => {
    // Arrange
    const { auth } = setup({ maximumSessions: 2 })
    const browser = await browserWith(auth, 'Ada', 'Grace', 'Linus')

    // Act
    await browser.call('/sign-in/email', { body: { email: 'ada@example.com', password: PASSWORD } })

    // Assert
    const emails = (await held(browser)).map((s) => s.user.email).sort()
    expect(emails).toEqual(['ada@example.com', 'grace@example.com'])
  })

  it('ignores a device cookie whose signature was changed', async () => {
    // Arrange
    const { auth } = setup()
    const browser = await browserWith(auth, 'Ada')
    const name = [...browser.cookies.keys()].find((key) => key.includes('.ms_')) ?? ''
    browser.cookies.set(name, `${browser.cookies.get(name)}x`)

    // Act
    const sessions = await held(browser)

    // Assert
    expect(name).not.toBe('')
    expect(sessions).toEqual([])
  })

  it('refuses a switch from another site', async () => {
    // Arrange
    const { auth } = setup()
    const browser = await browserWith(auth, 'Ada', 'Grace')
    const ada = (await held(browser)).find((s) => s.user.email === 'ada@example.com')
    const cookie = [...browser.cookies].map(([n, v]) => `${n}=${v}`).join('; ')

    // Act
    const res = await auth.handler(
      new Request(`${BASE}/api/auth/multi-session/set-active`, {
        method: 'POST',
        headers: { cookie, origin: 'https://evil.test', 'content-type': 'application/json' },
        body: JSON.stringify({ sessionId: ada?.session.id }),
      }),
    )

    // Assert
    expect(res.status).toBe(403)
  })

  it('checks its options at startup', () => {
    // Arrange
    const bad = [0, 11, 2.5]

    // Act
    const attempts = bad.map((maximumSessions) => () => multiSession({ maximumSessions }))

    // Assert
    for (const attempt of attempts) expect(attempt).toThrow(/maximumSessions/)
  })
})
