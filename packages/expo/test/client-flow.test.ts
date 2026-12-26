import { describe, expect, it } from 'vitest'
import {
  type AuthSessionBrowser,
  createExpoClient,
  memoryTokens,
  signInWithBrowser,
  webCrypto,
} from '../src/index'
import { APP_LINK, BASE, expoAuth, location, SystemBrowser } from './harness'

type Server = ReturnType<typeof expoAuth>

/** A system browser that walks the real server and GitHub, like ASWebAuthenticationSession. */
function realBrowser({ auth, gh }: Server): AuthSessionBrowser & { opened: string[] } {
  const opened: string[] = []
  return {
    opened,
    async openAuthSessionAsync(url) {
      opened.push(url)
      const browser = new SystemBrowser(auth)
      const start = await browser.open(url)
      const back = await browser.open(gh.approve(location(start)))
      const finish = await browser.open(new URL(location(back), BASE).toString())
      return { type: 'success', url: location(finish) }
    },
  }
}

function appClient(server: Server, browser: AuthSessionBrowser) {
  const tokens = memoryTokens()
  const fetch = ((input: RequestInfo | URL, init?: RequestInit) =>
    server.auth.handler(new Request(input, init))) as typeof globalThis.fetch
  const client = createExpoClient({ baseURL: BASE, tokens, callbackURL: APP_LINK, browser, fetch })
  return { client, tokens }
}

describe('createExpoClient against a real server', () => {
  it('signs in through the browser, keeps the token and stays signed in', async () => {
    // Arrange
    const server = expoAuth()
    const browser = realBrowser(server)
    const { client, tokens } = appClient(server, browser)

    // Act
    const result = await client.expo.signInSocial('github')
    const session = await client.$fetch<{ user: { email: string } } | null>({
      path: '/get-session',
      method: 'GET',
    })

    // Assert
    expect(result.error).toBeNull()
    expect(await tokens.get()).not.toBeNull()
    expect(session.data?.user.email).toBe('ada@example.com')
    expect(new URL(browser.opened[0] ?? '').searchParams.get('callback')).toBe(APP_LINK)
    expect(new URL(browser.opened[0] ?? '').searchParams.has('verifier')).toBe(false)
    client.expo.dispose()
  })

  it('forgets the token on sign-out', async () => {
    // Arrange
    const server = expoAuth()
    const { client, tokens } = appClient(server, realBrowser(server))
    await client.expo.signInSocial('github')

    // Act
    await client.$fetch({ path: '/sign-out', method: 'POST' })

    // Assert
    expect(await tokens.get()).toBeNull()
    expect(await client.expo.hasToken()).toBe(false)
  })

  it('says what is missing when social sign-in is not set up', async () => {
    // Arrange
    const client = createExpoClient({ baseURL: BASE, tokens: memoryTokens() })

    // Act
    const result = await client.expo.signInSocial('github')
    const passkey = await client.expo.signInWithPasskey()

    // Assert
    expect(result.error?.code).toBe('NOT_CONFIGURED')
    expect(passkey.error?.code).toBe('NOT_CONFIGURED')
  })
})

describe('signInWithBrowser', () => {
  const deps = (url: string | undefined, type = 'success') => {
    const posted: unknown[] = []
    return {
      posted,
      deps: {
        authURL: `${BASE}/api/auth`,
        callbackURL: APP_LINK,
        crypto: webCrypto(),
        browser: { openAuthSessionAsync: async () => ({ type, url }) } as AuthSessionBrowser,
        $fetch: (async (request: { body?: unknown }) => {
          posted.push(request.body)
          return { data: {}, error: null }
        }) as never,
        refetch: async () => undefined,
      },
    }
  }

  it.each([
    ['a cancelled window', undefined, 'cancel', 'SIGN_IN_CANCELLED'],
    ['another app link', 'myapp://evil/callback?code=c', 'success', 'INVALID_CALLBACK'],
    ['another scheme', 'https://auth/callback?code=c', 'success', 'INVALID_CALLBACK'],
    ['a link without a code', APP_LINK, 'success', 'INVALID_CALLBACK'],
    ['a safe error', `${APP_LINK}?error=access_denied`, 'success', 'ACCESS_DENIED'],
    ['an odd error', `${APP_LINK}?error=%3Cscript%3E`, 'success', 'SIGN_IN_FAILED'],
  ])('refuses %s without calling the server', async (_name, url, type, code) => {
    // Arrange
    const { deps: d, posted } = deps(url, type)

    // Act
    const result = await signInWithBrowser(d, 'github')

    // Assert
    expect(result.error?.code).toBe(code)
    expect(posted).toHaveLength(0)
  })

  it('sends the code with its verifier', async () => {
    // Arrange
    const { deps: d, posted } = deps(`${APP_LINK}?code=abc`)

    // Act
    await signInWithBrowser(d, 'github')

    // Assert
    expect(posted[0]).toMatchObject({ code: 'abc', verifier: expect.stringMatching(/^[\w-]{43}$/) })
  })
})
