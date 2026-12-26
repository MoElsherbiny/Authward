import { describe, expect, it } from 'vitest'
import { type PasskeyOptions, type PasskeySignUpLink, passkey } from '../src'
import { softAuthenticator } from './fixtures/authenticator'
import { BASE, Browser, PASSWORD, pluginAuth, signedUp, signIn } from './fixtures/harness'

type Key = Awaited<ReturnType<typeof softAuthenticator>>
type Answer = { code?: string; id: string; name: string | null; transports: string[] }
const VERIFY = '/passkey/verify-registration'

function setup(options: PasskeyOptions = {}) {
  const { auth, events } = pluginAuth([passkey(options)], { rateLimit: { enabled: false } })
  const add = async (browser: Browser, key: Key) => {
    const asked = await browser.json<never>('/passkey/generate-register-options')
    return browser.json<Answer>(VERIFY, { body: { response: key.create(asked.data) } })
  }
  return { auth, events, add }
}

/** Signs up a second person. */
async function bob(auth: ConstructorParameters<typeof Browser>[0]) {
  const browser = new Browser(auth)
  await browser.call('/sign-up/email', {
    body: { name: 'Bob', email: 'bob@example.com', password: PASSWORD },
  })
  return browser
}

describe('adding a passkey', () => {
  it.each([
    ['nothing', null],
    ['text', 'response'],
    ['no id', { type: 'public-key' }],
    ['an empty id', { id: '' }],
    ['an id that is no text', { id: 7 }],
    ['an id longer than WebAuthn allows', { id: 'a'.repeat(1365) }],
  ])('refuses a response that is %s', async (_, response) => {
    // Arrange
    const { auth } = setup()
    const ada = await signedUp(auth)

    // Act
    const answer = await ada.json<Answer>(VERIFY, { body: { response } })

    // Assert
    expect(answer.status).toBe(400)
    expect(answer.data.code).toBe('VALIDATION_ERROR')
  })

  it('never lets a second account take a passkey that is in use', async () => {
    // Arrange
    const { auth, events, add } = setup()
    const key = await softAuthenticator(BASE, 'app.test')
    const first = await add(await signedUp(auth), key)

    // Act
    const second = await add(await bob(auth), key)

    // Assert
    expect(first.status).toBe(200)
    expect(second.data.code).toBe('PASSKEY_VERIFICATION_FAILED')
    expect(await (await auth.$context).store.count('passkey')).toBe(1)
    expect(events.filter((event) => event.type === 'passkey.added')).toHaveLength(1)
  })

  it('takes an authenticator that does not say how it connects, and signs in with it', async () => {
    // Arrange
    const { auth } = setup()
    const ada = await signedUp(auth)
    const key = await softAuthenticator(BASE, 'app.test')
    const asked = await ada.json<never>('/passkey/generate-register-options')
    const created = key.create(asked.data)
    const { transports: _, ...response } = created.response

    // Act
    const added = await ada.json<Answer>(VERIFY, { body: { response: { ...created, response } } })
    const later = new Browser(auth)
    const prompt = await later.json<never>('/passkey/generate-authenticate-options')
    const signedIn = await later.call('/sign-in/passkey', {
      body: { response: await key.get(prompt.data) },
    })

    // Assert
    expect(added.status).toBe(200)
    expect(added.data).toMatchObject({ name: null, transports: [] })
    expect(signedIn.status).toBe(200)
  })
})

describe('using a passkey', () => {
  it('refuses the passkey of someone else to confirm a change', async () => {
    // Arrange
    const { auth, add } = setup()
    const mine = await softAuthenticator(BASE, 'app.test')
    const theirs = await softAuthenticator(BASE, 'app.test')
    const ada = await signedUp(auth)
    await add(ada, mine)
    await add(await bob(auth), theirs)
    const asked = await ada.json<never>('/passkey/step-up-options', { post: true })

    // Act
    const answer = await ada.json<Answer>('/passkey/verify-step-up', {
      body: { response: await theirs.get(asked.data) },
    })

    // Assert
    expect(asked.status).toBe(200)
    expect(answer.data.code).toBe('PASSKEY_NOT_FOUND')
  })

  it('refuses a passkey whose account is gone', async () => {
    // Arrange
    const { auth, add } = setup()
    const key = await softAuthenticator(BASE, 'app.test')
    await add(await signedUp(auth), key)
    await (await auth.$context).store.deleteMany('user', [])
    const browser = new Browser(auth)
    const asked = await browser.json<never>('/passkey/generate-authenticate-options')

    // Act
    const answer = await browser.json<Answer>('/sign-in/passkey', {
      body: { response: await key.get(asked.data) },
    })

    // Assert
    expect(answer.status).toBe(401)
    expect(browser.has('session_token')).toBe(false)
  })

  it('asks for verification as preferred when the option leaves it out', async () => {
    // Arrange
    const { auth } = setup({ authenticatorSelection: { residentKey: 'required' } })
    const browser = new Browser(auth)
    await signedUp(auth)

    // Act
    const asked = await browser.json<{ userVerification: string }>(
      '/passkey/generate-authenticate-options',
    )
    const password = await signIn(browser)

    // Assert
    expect(asked.data.userVerification).toBe('preferred')
    // Without a passkey there is no second step to offer.
    expect(password.data.session).toBeDefined()
  })
})

describe('signing up with a passkey', () => {
  async function linked() {
    const links: PasskeySignUpLink[] = []
    const sendLink = (data: PasskeySignUpLink) => void links.push(data)
    const { auth, add } = setup({ signUp: { sendLink, url: '/finish' } })
    const browser = new Browser(auth)
    await browser.call('/passkey/request-sign-up', { body: { email: 'new@example.com' } })
    const token = links[0]?.token ?? ''
    const finish = async (key: Key) => {
      const asked = await browser.json<{ user: { displayName: string } }>(
        '/passkey/sign-up-options',
        { body: { token } },
      )
      const response = key.create(asked.data as never)
      const answer = await browser.json<Answer>('/sign-up/passkey', { body: { token, response } })
      return { asked, answer }
    }
    return { auth, add, browser, finish }
  }

  it('refuses a link that was never sent', async () => {
    // Arrange
    const { browser } = await linked()

    // Act
    const answer = await browser.json<Answer>('/passkey/sign-up-options', {
      body: { token: 'made-up' },
    })

    // Assert
    expect(answer.data.code).toBe('INVALID_TOKEN')
  })

  it('shows the email to someone who gave no name, and stores an unnamed passkey', async () => {
    // Arrange
    const { auth, finish } = await linked()

    // Act
    const { asked, answer } = await finish(await softAuthenticator(BASE, 'app.test'))
    const [row] = await (await auth.$context).store.findMany('passkey')

    // Assert
    expect(asked.data.user.displayName).toBe('new@example.com')
    expect(answer.status).toBe(200)
    expect(row?.name).toBeNull()
  })

  it('refuses a passkey of another account, and keeps the link for a new one', async () => {
    // Arrange
    const { auth, add, finish } = await linked()
    const used = await softAuthenticator(BASE, 'app.test')
    await add(await signedUp(auth), used)

    // Act
    const taken = await finish(used)
    const usersThen = await (await auth.$context).store.count('user')
    const fresh = await finish(await softAuthenticator(BASE, 'app.test'))

    // Assert
    expect(taken.answer.data.code).toBe('PASSKEY_VERIFICATION_FAILED')
    expect(usersThen).toBe(1)
    expect(fresh.answer.status).toBe(200)
  })
})
