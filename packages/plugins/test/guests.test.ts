import { describe, expect, it } from 'vitest'
import { type AnonymousOptions, anonymous } from '../src/anonymous/plugin'
import { apiKey } from '../src/api-key/plugin'
import { multiSession } from '../src/multi-session/plugin'
import { phoneNumber } from '../src/phone-number/plugin'
import { twoFactor } from '../src/two-factor/plugin'
import { Browser, PASSWORD, pluginAuth, signedUp, signIn } from './fixtures/harness'

const NUMBER = '+14155550123'
type Person = { user: { id: string; isAnonymous: boolean } }

function setup(options: AnonymousOptions = {}) {
  const linked: string[] = []
  const codes: string[] = []
  const { auth, events } = pluginAuth(
    [
      anonymous({
        onLinkAccount: ({ anonymousUser }) => void linked.push(anonymousUser.id),
        ...options,
      }),
      phoneNumber({ sendOTP: ({ code }) => void codes.push(code) }),
      twoFactor(),
      apiKey(),
      multiSession(),
    ],
    {
      rateLimit: { enabled: false },
      user: { changeEmail: { enabled: true }, deleteUser: { enabled: true } },
    },
  )
  const guest = async () => {
    const browser = new Browser(auth)
    const { data } = await browser.json<Person>('/sign-in/anonymous', { post: true })
    return { browser, id: data.user.id }
  }
  /** The guest proves a phone number, which makes them a real user. */
  const upgrade = async (browser: Browser) => {
    await browser.call('/phone-number/send-otp', { body: { phoneNumber: NUMBER } })
    return browser.call('/phone-number/verify', {
      body: { phoneNumber: NUMBER, code: codes.at(-1) },
    })
  }
  const exists = async (id: string) =>
    (await (await auth.$context).store.findOne('user', [{ field: 'id', value: id }])) !== null
  return { auth, events, linked, guest, upgrade, exists }
}

describe('what guests may do', () => {
  it('refuses to change how the account signs in', async () => {
    // Arrange
    const { guest } = setup()
    const { browser } = await guest()
    const attempts = {
      '/change-email': { newEmail: 'eve@example.com' },
      '/change-password': { currentPassword: PASSWORD, newPassword: 'a brand new passphrase' },
      '/two-factor/enable': {},
      '/api-key/create': { name: 'ci' },
    }

    // Act
    const answers = await Promise.all(
      Object.entries(attempts).map(([path, body]) => browser.json(path, { body })),
    )

    // Assert
    expect(answers.map((answer) => answer.data.code)).toEqual(
      Array(4).fill('ANONYMOUS_NOT_ALLOWED'),
    )
  })

  it('refuses the extra paths the app lists, and checks that they exist', async () => {
    // Arrange
    const { guest } = setup({ blockedPaths: ['/update-user'] })
    const { browser } = await guest()

    // Act
    const answer = await browser.json('/update-user', { body: { name: 'Eve' } })

    // Assert
    expect(answer.data.code).toBe('ANONYMOUS_NOT_ALLOWED')
    expect(() => setup({ blockedPaths: ['/nope'] })).toThrow('blockedPaths')
  })

  it('lets a guest delete their own data', async () => {
    // Arrange
    const { guest, exists } = setup()
    const { browser, id } = await guest()

    // Act
    const answer = await browser.call('/delete-user', { body: {} })

    // Assert
    expect(answer.status).toBe(200)
    expect(await exists(id)).toBe(false)
  })
})

describe('guests who become real users', () => {
  it('stop being anonymous once they prove a phone number', async () => {
    // Arrange
    const { guest, upgrade, events } = setup()
    const { browser, id } = await guest()

    // Act
    const verified = await upgrade(browser)
    const session = await browser.json<Person>('/get-session')

    // Assert
    expect(verified.status).toBe(200)
    expect(session.data.user).toMatchObject({ id, isAnonymous: false })
    expect(events.filter((event) => event.type === 'user.upgraded')).toEqual([
      expect.objectContaining({ userId: id }),
    ])
  })

  it('are never deleted when they later sign in to another account', async () => {
    // Arrange
    const { auth, guest, upgrade, exists, linked } = setup()
    await signedUp(auth)
    const { browser, id } = await guest()
    await upgrade(browser)
    // An account marked before the upgrade was noticed, as after a lost event.
    const { store } = await auth.$context
    await store.updateMany('user', [{ field: 'id', value: id }], { isAnonymous: true })

    // Act
    const other = await signIn(browser)

    // Assert
    expect(other.status).toBe(200)
    expect(await exists(id)).toBe(true)
    expect(linked).toEqual([])
  })
})

describe('guests who sign in to an account', () => {
  it('are deleted like any user, with the event', async () => {
    // Arrange
    const { auth, guest, exists, events, linked } = setup()
    await signedUp(auth)
    const { browser, id } = await guest()

    // Act
    await signIn(browser)

    // Assert
    expect(linked).toEqual([id])
    expect(await exists(id)).toBe(false)
    expect(events).toContainEqual(expect.objectContaining({ type: 'user.deleted', userId: id }))
  })

  it('are kept when moving their data fails, and the sign-in still works', async () => {
    // Arrange
    const { auth, guest, exists } = setup({
      onLinkAccount: () => Promise.reject(new Error('the cart service is down')),
    })
    await signedUp(auth)
    const { browser, id } = await guest()
    const second = await guest()

    // Act
    const answer = await signIn(browser)
    const signUp = await second.browser.call('/sign-up/email', {
      body: { name: 'Bo', email: 'bo@example.com', password: PASSWORD },
    })

    // Assert
    expect([answer.status, signUp.status]).toEqual([200, 200])
    expect([await exists(id), await exists(second.id)]).toEqual([true, true])
  })
})
