import { describe, expect, it, vi } from 'vitest'
import { lastLoginMethod } from '../src/last-login-method/plugin'
import { magicLink } from '../src/magic-link/plugin'
import type { MagicLinkData, MagicLinkOptions } from '../src/magic-link/types'
import { BASE, Browser, pluginAuth, signedUp } from './fixtures/harness'

const EMAIL = 'ada@example.com'

function setup(options: Partial<MagicLinkOptions> = {}) {
  const sent: MagicLinkData[] = []
  const { auth, events } = pluginAuth([
    magicLink({ sendMagicLink: (data) => void sent.push(data), ...options }),
    lastLoginMethod(),
  ])
  return { auth, events, sent }
}

/** The path and query of a link, relative to the auth routes. */
const pathOf = (link: string): string => link.slice(`${BASE}/api/auth`.length)

async function requestLink(browser: Browser, body: Record<string, unknown> = {}) {
  return browser.json('/sign-in/magic-link', { body: { email: EMAIL, ...body } })
}

describe('magic link', () => {
  it('signs a new person up from the same browser and marks the email verified', async () => {
    // Arrange
    const { auth, sent, events } = setup()
    const browser = new Browser(auth)
    await requestLink(browser, { name: 'Ada', callbackURL: '/app', newUserCallbackURL: '/welcome' })

    // Act
    const opened = await browser.call(pathOf(sent[0]?.url ?? ''))
    const session = await browser.json<{ user: { emailVerified: boolean; name: string } }>(
      '/get-session',
    )

    // Assert
    expect(opened.status).toBe(302)
    expect(opened.headers.get('location')).toBe('/welcome')
    expect(session.data.user).toMatchObject({ emailVerified: true, name: 'Ada' })
    expect(events.map((event) => event.type)).toContain('user.created')
    expect(browser.has('last_login_method')).toBe(true)
  })

  it('signs an existing user in and sends them to the callback URL', async () => {
    // Arrange
    const { auth, sent } = setup()
    await signedUp(auth)
    const browser = new Browser(auth)
    await requestLink(browser, { callbackURL: '/app', newUserCallbackURL: '/welcome' })

    // Act
    const opened = await browser.call(pathOf(sent[0]?.url ?? ''))

    // Assert
    expect(opened.headers.get('location')).toBe('/app')
    expect((await browser.json('/get-session')).data).toMatchObject({ user: { email: EMAIL } })
  })

  it('asks another browser to approve, so a mail scanner never signs anyone in', async () => {
    // Arrange
    const { auth, sent } = setup()
    await requestLink(new Browser(auth))
    const other = new Browser(auth)
    const link = pathOf(sent[0]?.url ?? '')

    // Act
    const page = await other.call(link)
    const html = await page.text()
    const before = await other.json('/get-session')
    const approved = await other.call('/magic-link/verify', {
      body: { token: new URL(sent[0]?.url ?? '').searchParams.get('token') },
    })

    // Assert
    expect(page.headers.get('content-type')).toContain('text/html')
    expect(page.headers.get('x-frame-options')).toBe('DENY')
    expect(html).toContain('<form method="post"')
    expect(before.data).toBeNull()
    expect(approved.status).toBe(302)
    expect((await other.json('/get-session')).data).toMatchObject({ user: { email: EMAIL } })
  })

  it('lets the confirm page redirect to the callback URLs on other trusted origins', async () => {
    // Arrange
    const app = 'https://app.example.com'
    const sent: MagicLinkData[] = []
    const { auth } = pluginAuth([magicLink({ sendMagicLink: (data) => void sent.push(data) })], {
      trustedOrigins: [app],
    })
    const policyFor = async (body: Record<string, unknown>) => {
      await requestLink(new Browser(auth), body)
      const page = await new Browser(auth).call(pathOf(sent.at(-1)?.url ?? ''))
      return page.headers.get('content-security-policy')
    }

    // Act
    const elsewhere = await policyFor({
      callbackURL: `${app}/home`,
      errorCallbackURL: `${app}/oops`,
    })
    const local = await policyFor({ callbackURL: '/home' })

    // Assert
    expect(elsewhere).toContain(`form-action 'self' ${app}; frame-ancestors 'none'`)
    expect(local).toContain("form-action 'self'; frame-ancestors")
  })

  it('works once only', async () => {
    // Arrange
    const { auth, sent } = setup()
    const browser = new Browser(auth)
    await requestLink(browser, { errorCallbackURL: '/sign-in' })
    const link = pathOf(sent[0]?.url ?? '')
    await browser.call(link)

    // Act
    const replay = await browser.call(link)

    // Assert
    expect(replay.headers.get('location')).toBe('/sign-in?error=invalid_token')
  })

  it('expires', async () => {
    // Arrange
    const { auth, sent } = setup({ expiresIn: 60 })
    const browser = new Browser(auth)
    await requestLink(browser)
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 61_000 })

    // Act
    const late = await browser.call(pathOf(sent[0]?.url ?? '')).finally(() => vi.useRealTimers())

    // Assert
    expect(late.headers.get('location')).toContain('error=invalid_token')
  })

  it('answers the same for unknown emails when sign-up is off, and sends nothing', async () => {
    // Arrange
    const { auth, sent } = setup({ disableSignUp: true })

    // Act
    const answer = await requestLink(new Browser(auth))

    // Assert
    expect(answer.data).toEqual({ status: true })
    expect(sent).toHaveLength(0)
  })

  it('refuses callback URLs on other sites', async () => {
    // Arrange
    const { auth, sent } = setup()

    // Act
    const answer = await requestLink(new Browser(auth), { callbackURL: 'https://evil.test' })

    // Assert
    expect(answer.status).toBe(400)
    expect(sent).toHaveLength(0)
  })

  it('refuses a made-up token', async () => {
    // Arrange
    const { auth } = setup()

    // Act
    const answer = await new Browser(auth).call('/magic-link/verify?token=made-up')

    // Assert
    expect(answer.headers.get('location')).toContain('error=invalid_token')
  })
})
