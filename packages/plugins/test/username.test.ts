import { describe, expect, it } from 'vitest'
import { username } from '../src/index'
import { PASSWORD } from './fixtures/harness'
import { enableTotp } from './fixtures/two-factor'
import { EMAIL, type Extra, usernameAuth } from './fixtures/username'

const verifying: Extra = {
  emailAndPassword: { enabled: true, requireEmailVerification: true },
  emailVerification: { sendVerificationEmail: () => {} },
}

describe('signing up and in with a username', () => {
  it('creates the user, keeps the spelling, and signs in whatever the case', async () => {
    // Arrange
    const { signUp, signIn } = usernameAuth()

    // Act
    const up = await signUp('Ada_Lovelace')
    const results = await Promise.all(['ada_lovelace', ' ADA_LOVELACE '].map((n) => signIn(n)))

    // Assert
    expect(up.data).toMatchObject({
      signedIn: true,
      user: { username: 'ada_lovelace', displayUsername: 'Ada_Lovelace', name: 'Ada_Lovelace' },
    })
    expect(results.map((result) => result.status)).toEqual([200, 200])
  })

  it('answers an unknown name and a wrong password the same', async () => {
    // Arrange
    const { signUp, signIn, events } = usernameAuth()
    await signUp('ada')

    // Act
    const wrong = await signIn('ada', 'not the password')
    const unknown = await signIn('nobody-here', 'not the password')

    // Assert
    expect(wrong).toEqual(unknown)
    expect(wrong).toMatchObject({ status: 401, data: { code: 'INVALID_USERNAME_OR_PASSWORD' } })
    expect(events.filter((e) => e.type === 'sign-in.failed')).toHaveLength(2)
  })

  it('locks a name after repeated failures, known or not', async () => {
    // Arrange
    const { signUp, signIn } = usernameAuth()
    await signUp('ada')
    // Each request comes from its own address, so the wider limit for many networks applies.
    for (let i = 0; i < 50; i++)
      await Promise.all([signIn('ada', `guess number ${i}`), signIn('ghost', `guess number ${i}`)])

    // Act
    const statuses = [(await signIn('ada')).status, (await signIn('ghost')).status]

    // Assert
    expect(statuses).toEqual([429, 429])
  })

  it('asks for the second factor', async () => {
    // Arrange
    const { signUp, signIn, browser } = usernameAuth()
    const ada = browser()
    await signUp('ada', {}, ada)
    await enableTotp(ada)

    // Act
    const result = await signIn('ada')

    // Assert
    expect(result.data).toMatchObject({ challenge: 'totp' })
  })

  it('never takes the username from email sign-up or update-user', async () => {
    // Arrange
    const { browser } = usernameAuth()
    const ada = browser()

    // Act
    const up = await ada.json<{ user: Record<string, unknown> }>('/sign-up/email', {
      body: { name: 'Ada', email: EMAIL, password: PASSWORD, username: 'admin' },
    })
    const update = await ada.json('/update-user', { body: { username: 'admin' } })

    // Assert
    expect(up.data.user.username ?? null).toBeNull()
    expect(update.status).toBe(400)
  })
})

describe('which names are allowed', () => {
  it('refuses bad shapes, look-alike spellings and reserved names', async () => {
    // Arrange
    const { signUp, available } = usernameAuth({ reserved: ['acme'] })
    const reasons = async (names: string[]) =>
      (await Promise.all(names.map(available))).map((result) => result.data.reason)

    // Act
    const invalid = await reasons(['ab', 'a'.repeat(31), 'a b', 'a@b.co', '.ada', 'a..b', 'аda'])
    const reserved = await reasons(['admin', 'Ad.min', 'a_d_m_i_n', 'ACME', 'support'])
    const wide = await signUp('ａｄａ')

    // Assert
    expect(new Set(invalid)).toEqual(new Set(['invalid']))
    expect(new Set(reserved)).toEqual(new Set(['reserved']))
    expect(wide.data).toMatchObject({ user: { username: 'ada' } })
  })

  it('takes a pattern and a check of your own, but never an @', async () => {
    // Arrange
    const { available } = usernameAuth({
      pattern: /^[\p{L}@]+$/u,
      validate: async (name) => name !== 'rude',
    })

    // Act
    const results = await Promise.all(['مريم', 'rude', 'a@b'].map(available))

    // Assert
    expect(results.map((result) => result.data.available)).toEqual([true, false, false])
  })

  it('refuses options that make no sense', () => {
    // Act and assert
    expect(() => username({ minLength: 0 })).toThrow('minLength')
    expect(() => username({ minLength: 9, maxLength: 5 })).toThrow('maxLength')
    expect(() => username({ pattern: /x/g })).toThrow('pattern')
    expect(() => usernameAuth({}, { emailAndPassword: { enabled: false } })).toThrow(
      'emailAndPassword',
    )
    expect(() => usernameAuth({ emailOptional: true }, verifying)).toThrow('emailOptional')
  })
})

describe('taken names', () => {
  it('are refused at sign-up, in any case, and only one of two racing sign-ups wins', async () => {
    // Arrange
    const { signUp } = usernameAuth()

    // Act
    const raced = await Promise.all([
      signUp('ada', { email: 'one@b.co' }),
      signUp('ADA', { email: 'two@b.co' }),
    ])
    const later = await signUp('Ada', { email: 'three@b.co' })

    // Assert
    expect(raced.map((result) => result.status).sort()).toEqual([200, 409])
    expect(later.data).toMatchObject({ code: 'USERNAME_TAKEN' })
  })

  it('do not reveal whether an email has an account', async () => {
    // Arrange
    const { signUp, available } = usernameAuth({}, verifying)
    await signUp('ada')

    // Act
    const taken = await signUp('first-try')
    const fresh = await signUp('second-try', { email: 'new@b.co' })
    const names = await Promise.all(['first-try', 'second-try'].map(available))

    // Assert
    expect(taken).toEqual(fresh)
    expect(names[0]).toEqual(names[1])
    expect(names[0]?.data).toEqual({ available: false, reason: 'taken' })
  })

  it('can be hidden from the availability route', async () => {
    // Arrange
    const { available } = usernameAuth({ availability: false })

    // Act
    const result = await available('ada')

    // Assert
    expect(result.status).toBe(404)
  })
})

describe('users without an email', () => {
  it('sign up with emailOptional, and are asked for one otherwise', async () => {
    // Arrange
    const optional = usernameAuth({ emailOptional: true })
    const required = usernameAuth()

    // Act
    const without = await optional.signUp('ada', { email: undefined })
    const refused = await required.signUp('ada', { email: undefined })

    // Assert
    expect(without.data).toMatchObject({
      user: { email: expect.stringMatching(/@no-email\.invalid$/), emailVerified: false },
    })
    expect((await optional.signIn('ada')).status).toBe(200)
    expect(refused.data).toMatchObject({ code: 'VALIDATION_ERROR' })
  })
})
