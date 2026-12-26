import { describe, expect, it } from 'vitest'
import { type PasskeyOptions, type PasskeySignUpLink, passkey } from '../src'
import { softAuthenticator } from './fixtures/authenticator'
import { BASE, Browser, PASSWORD, pluginAuth, signedUp } from './fixtures/harness'

const EMAIL = 'new@example.com'
type Person = { code?: string; user: { id: string; email: string; emailVerified: boolean } }

function setup(options: PasskeyOptions = {}) {
  const links: PasskeySignUpLink[] = []
  const { auth, events } = pluginAuth(
    [
      passkey({
        signUp: { sendLink: (data) => void links.push(data), url: '/finish' },
        ...options,
      }),
    ],
    { rateLimit: { enabled: false } },
  )
  const request = (email = EMAIL) =>
    new Browser(auth).json('/passkey/request-sign-up', { body: { email, name: 'Neo' } })
  const finish = async (token: string, key?: Awaited<ReturnType<typeof softAuthenticator>>) => {
    const browser = new Browser(auth)
    const authenticator = key ?? (await softAuthenticator(BASE, 'app.test'))
    const options = await browser.json<{ code?: string }>('/passkey/sign-up-options', {
      body: { token },
    })
    if (options.status !== 200) return { browser, key: authenticator, answer: options as never }
    const response = authenticator.create(options.data as never)
    const answer = await browser.json<Person>('/sign-up/passkey', {
      body: { token, response, name: 'Phone' },
    })
    return { browser, key: authenticator, answer }
  }
  return { auth, events, links, request, finish }
}

describe('sign-up with a passkey', () => {
  it('creates a verified account from an emailed link and a passkey, and signs in again', async () => {
    // Arrange
    const s = setup()
    await s.request('  New@Example.com ')
    const link = s.links[0]

    // Act
    const { answer, key } = await s.finish(link?.token ?? '')
    const later = new Browser(s.auth)
    const asked = await later.json<never>('/passkey/generate-authenticate-options')
    const again = await later.json<Person>('/sign-in/passkey', {
      body: { response: await key.get(asked.data) },
    })

    // Assert
    expect(link).toMatchObject({ email: EMAIL, existingUser: false })
    expect(link?.url).toBe(`${BASE}/finish?token=${link?.token}`)
    expect(answer.status).toBe(200)
    expect(answer.data.user).toMatchObject({ email: EMAIL, name: 'Neo', emailVerified: true })
    expect(again.data.user.id).toBe(answer.data.user.id)
    expect(s.events.map((event) => event.type)).toEqual(
      expect.arrayContaining(['user.created', 'passkey.added', 'sign-in.succeeded']),
    )
  })

  it('lets a link make one account only', async () => {
    // Arrange
    const s = setup()
    await s.request()
    const token = s.links[0]?.token ?? ''

    // Act
    const results = await Promise.all([s.finish(token), s.finish(token)])
    const { store } = await s.auth.$context

    // Assert
    expect(results.map((result) => result.answer.status).sort()).toEqual([200, 400])
    expect(await store.count('user')).toBe(1)
    expect(await store.count('passkey')).toBe(1)
  })

  it('answers the same for a known address, and tells only its owner', async () => {
    // Arrange
    const s = setup()
    await signedUp(s.auth)
    const { store } = await s.auth.$context
    await store.updateMany('user', [], { emailVerified: true })

    // Act
    const known = await s.request('ada@example.com')
    const unknown = await s.request()
    const { answer } = await s.finish(s.links[0]?.token ?? '')

    // Assert
    expect(known).toEqual(unknown)
    expect(s.links.map((link) => link.existingUser)).toEqual([true, false])
    expect(answer.data.code).toBe('USER_ALREADY_EXISTS')
  })

  it('takes an unverified account away from whoever made it first', async () => {
    // Arrange
    const s = setup()
    const squatter = new Browser(s.auth)
    await squatter.call('/sign-up/email', {
      body: { name: 'Eve', email: EMAIL, password: PASSWORD },
    })
    await s.request()

    // Act
    const { answer } = await s.finish(s.links[0]?.token ?? '')
    const password = await new Browser(s.auth).call('/sign-in/email', {
      body: { email: EMAIL, password: PASSWORD },
    })

    // Assert
    expect(answer.status).toBe(200)
    expect(password.status).toBe(401)
  })

  it('sends one address ten links an hour at most, and needs the option', async () => {
    // Arrange
    const s = setup()
    const off = pluginAuth([passkey()], { rateLimit: { enabled: false } })

    // Act
    const answers = []
    for (let i = 0; i < 12; i++) answers.push((await s.request()).data)
    const disabled = await new Browser(off.auth).json<{ code: string }>(
      '/passkey/request-sign-up',
      {
        body: { email: EMAIL },
      },
    )

    // Assert
    expect(answers).toEqual(Array(12).fill({ status: true }))
    expect(s.links).toHaveLength(10)
    expect(disabled.data.code).toBe('FEATURE_DISABLED')
  })
})
