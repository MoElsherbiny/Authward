import { describe, expect, it } from 'vitest'
import { anonymous } from '../src/anonymous/plugin'
import { Browser, PASSWORD, pluginAuth } from './fixtures/harness'

async function signUpAs(auth: ReturnType<typeof pluginAuth>['auth'], name: string, email: string) {
  const browser = new Browser(auth)
  await browser.call('/sign-up/email', { body: { name, email, password: PASSWORD } })
  return browser
}

describe('anonymous linking security', () => {
  it('prevents replaying onLinkAccount when disableDeleteAnonymousUser is true and revokes guest session', async () => {
    // Arrange
    const linked: { from: string; to: string }[] = []
    const { auth } = pluginAuth(
      [
        anonymous({
          disableDeleteAnonymousUser: true,
          onLinkAccount: ({ anonymousUser, newUser }) => {
            linked.push({ from: anonymousUser.id, to: newUser.id })
          },
        }),
      ],
      { rateLimit: { enabled: false } },
    )
    await signUpAs(auth, 'Ada', 'ada@example.com')
    await signUpAs(auth, 'Grace', 'grace@example.com')
    const guest = new Browser(auth)
    const { data: anon } = await guest.json<{ user: { id: string } }>('/sign-in/anonymous', {
      post: true,
    })
    const savedCookies = new Map(guest.cookies)

    // Act: sign into Ada with guest cookie, then replay saved guest cookie on Grace and check session
    await guest.call('/sign-in/email', { body: { email: 'ada@example.com', password: PASSWORD } })
    const replay = new Browser(auth)
    for (const [k, v] of savedCookies) replay.cookies.set(k, v)
    const oldSession = await replay.json<unknown>('/get-session')
    await replay.call('/sign-in/email', {
      body: { email: 'grace@example.com', password: PASSWORD },
    })

    // Assert
    expect(linked).toHaveLength(1)
    expect(linked[0]?.from).toBe(anon.user.id)
    expect(oldSession.data).toBeNull()
  })

  it('prevents concurrent double-link invoking onLinkAccount twice', async () => {
    // Arrange
    const linked: string[] = []
    const { auth } = pluginAuth(
      [
        anonymous({
          onLinkAccount: async ({ anonymousUser }) => {
            await new Promise((resolve) => setTimeout(resolve, 25))
            linked.push(anonymousUser.id)
          },
        }),
      ],
      { rateLimit: { enabled: false } },
    )
    await signUpAs(auth, 'Ada', 'ada@example.com')
    const guest = new Browser(auth)
    await guest.json('/sign-in/anonymous', { post: true })
    const b1 = new Browser(auth)
    const b2 = new Browser(auth)
    for (const [k, v] of guest.cookies) {
      b1.cookies.set(k, v)
      b2.cookies.set(k, v)
    }

    // Act
    await Promise.all([
      b1.call('/sign-in/email', { body: { email: 'ada@example.com', password: PASSWORD } }),
      b2.call('/sign-in/email', { body: { email: 'ada@example.com', password: PASSWORD } }),
    ])

    // Assert
    expect(linked).toHaveLength(1)
  })
})
