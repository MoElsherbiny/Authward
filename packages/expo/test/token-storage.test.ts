import { describe, expect, it, vi } from 'vitest'
import { createExpoClient, memoryTokens, type TokenStore } from '../src/index'
import { APP_LINK, BASE, expoAuth, jarFetch } from './harness'

const ADA = { email: 'ada@example.com', password: 'correct horse battery staple', name: 'Ada' }

function app(tokens: TokenStore) {
  const { auth } = expoAuth(undefined, { emailAndPassword: { enabled: true } })
  const native = jarFetch(auth)
  const client = createExpoClient({ baseURL: BASE, tokens, fetch: native.fetch })
  return { auth, native, client }
}

const signUp = { path: '/sign-up/email', method: 'POST', body: ADA } as const

describe('a token store that can not save', () => {
  it('ends the session it could not keep and says why', async () => {
    // Arrange
    const tokens: TokenStore = {
      ...memoryTokens(),
      set: () => Promise.reject(new Error('Install a keyring.')),
    }
    const { auth, client } = app(tokens)

    // Act
    const result = await client.$fetch(signUp)
    const sessions = await (await auth.$context).store.findMany('session', {})

    // Assert
    expect(result.error?.code).toBe('TOKEN_STORAGE_FAILED')
    expect(result.error?.message).toContain('Install a keyring.')
    expect(sessions).toHaveLength(0)
  })

  it('is found out before a sign-in when the store can tell', async () => {
    // Arrange
    const tokens: TokenStore = {
      ...memoryTokens(),
      check: () => {
        throw new Error('No keychain.')
      },
    }
    const { native, client } = app(tokens)
    const openAuthSessionAsync = vi.fn()
    const social = createExpoClient({
      baseURL: BASE,
      tokens,
      callbackURL: APP_LINK,
      browser: { openAuthSessionAsync },
      fetch: native.fetch,
    })

    // Act
    const password = await client.$fetch(signUp)
    const browser = await social.expo.signInSocial('github')

    // Assert
    expect(password.error?.code).toBe('TOKEN_STORAGE_FAILED')
    expect(browser.error?.code).toBe('TOKEN_STORAGE_FAILED')
    expect(native.sent).toHaveLength(0)
    expect(openAuthSessionAsync).not.toHaveBeenCalled()
  })
})

describe('a runtime without Web Crypto', () => {
  it('gets an error that names expoCrypto instead of a rejection', async () => {
    // Arrange
    const missing = () => {
      throw new TypeError("Cannot read property 'digest' of undefined")
    }
    const client = createExpoClient({
      baseURL: BASE,
      tokens: memoryTokens(),
      callbackURL: APP_LINK,
      browser: { openAuthSessionAsync: vi.fn() },
      crypto: { getRandomValues: (array) => array, sha256: missing },
    })

    // Act
    const result = await client.expo.signInSocial('github')

    // Assert
    expect(result.error?.code).toBe('NOT_CONFIGURED')
    expect(result.error?.message).toContain('expoCrypto(Crypto)')
  })
})
