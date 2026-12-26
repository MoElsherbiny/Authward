import type { AuthContext } from '@authward/core'
import { describe, expect, it } from 'vitest'
import { type AnonymousOptions, anonymous } from '../src/anonymous/plugin'
import { magicLink } from '../src/magic-link/plugin'
import { BASE, Browser, PASSWORD, pluginAuth, signedUp, signIn } from './fixtures/harness'

type SessionUser = { user: { id: string; email: string; isAnonymous: boolean } }

function setup(options: AnonymousOptions = {}) {
  const linked: { from: string; to: string }[] = []
  const links: string[] = []
  const { auth, events } = pluginAuth([
    anonymous({
      onLinkAccount: ({ anonymousUser, newUser }) =>
        void linked.push({ from: anonymousUser.id, to: newUser.id }),
      ...options,
    }),
    magicLink({ sendMagicLink: ({ url }) => void links.push(url) }),
  ])
  return { auth, events, linked, links }
}

async function anonymousBrowser(auth: Parameters<typeof signedUp>[0]) {
  const browser = new Browser(auth)
  const signedIn = await browser.json<SessionUser>('/sign-in/anonymous', { post: true })
  return { browser, user: signedIn.data.user }
}

describe('anonymous sign-in', () => {
  it('creates a user marked anonymous with a placeholder email', async () => {
    // Arrange
    const { auth, events } = setup()

    // Act
    const { browser, user } = await anonymousBrowser(auth)
    const session = await browser.json<SessionUser>('/get-session')

    // Assert
    expect(user.isAnonymous).toBe(true)
    expect(user.email).toMatch(/^[a-z0-9]+@anonymous\.invalid$/)
    expect(session.data.user.id).toBe(user.id)
    expect(events.map((event) => event.type)).toContain('user.created')
  })

  it('uses the email domain and name given', async () => {
    // Arrange
    const { auth } = setup({ emailDomainName: 'guest.example.com', generateName: () => 'Guest' })

    // Act
    const { browser } = await anonymousBrowser(auth)
    const session = await browser.json<{ user: { email: string; name: string } }>('/get-session')

    // Assert
    expect(session.data.user.email).toMatch(/@guest\.example\.com$/)
    expect(session.data.user.name).toBe('Guest')
  })

  it('refuses a second anonymous sign-in from an anonymous session', async () => {
    // Arrange
    const { auth } = setup()
    const { browser } = await anonymousBrowser(auth)

    // Act
    const again = await browser.json<{ code: string }>('/sign-in/anonymous', { post: true })

    // Assert
    expect(again.status).toBe(400)
    expect(again.data.code).toBe('ANONYMOUS_NOT_ALLOWED')
  })

  it('links and deletes the anonymous user when they sign up', async () => {
    // Arrange
    const { auth, linked } = setup()
    const { browser, user } = await anonymousBrowser(auth)

    // Act
    const signUp = await browser.json<SessionUser>('/sign-up/email', {
      body: { name: 'Ada', email: 'ada@example.com', password: PASSWORD },
    })
    const old = await userExists(auth, user.id)

    // Assert
    expect(linked).toEqual([{ from: user.id, to: signUp.data.user.id }])
    expect(signUp.data.user.isAnonymous).toBe(false)
    expect(old).toBe(false)
  })

  it('links when they sign in to an existing account another way', async () => {
    // Arrange
    const { auth, linked, links } = setup({ disableDeleteAnonymousUser: true })
    await signedUp(auth)
    const { browser, user } = await anonymousBrowser(auth)

    // Act
    await browser.call('/sign-in/magic-link', { body: { email: 'ada@example.com' } })
    await browser.call((links[0] ?? '').slice(`${BASE}/api/auth`.length))
    const session = await browser.json<SessionUser>('/get-session')

    // Assert
    expect(session.data.user.email).toBe('ada@example.com')
    expect(linked).toEqual([{ from: user.id, to: session.data.user.id }])
    expect(await userExists(auth, user.id)).toBe(true)
  })

  it('does nothing on a normal sign-in without an anonymous session', async () => {
    // Arrange
    const { auth, linked } = setup()
    await signedUp(auth)

    // Act
    const result = await signIn(new Browser(auth))

    // Assert
    expect(result.status).toBe(200)
    expect(linked).toEqual([])
  })
})

/** True when the user still exists. */
async function userExists(auth: { $context: Promise<AuthContext> }, id: string): Promise<boolean> {
  const { store } = await auth.$context
  return (await store.findOne('user', [{ field: 'id', value: id }])) !== null
}
