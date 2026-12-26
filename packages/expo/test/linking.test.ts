import { magicLink } from '@authward/plugins'
import { describe, expect, it } from 'vitest'
import {
  type AuthSessionBrowser,
  createExpoClient,
  memoryTokens,
  type TokenStore,
} from '../src/index'
import { APP_LINK, BASE, expoAuth, jarFetch, location, SystemBrowser } from './harness'

const ADA = { email: 'ada@example.com', password: 'correct horse battery staple', name: 'Ada' }

function setup() {
  const mails: string[] = []
  const server = expoAuth(undefined, {
    emailAndPassword: { enabled: true },
    plugins: [magicLink({ sendMagicLink: ({ url }) => void mails.push(url) })],
  })
  const { auth, gh } = server
  const system = new SystemBrowser(auth)
  const returned: string[] = []
  const browser: AuthSessionBrowser = {
    async openAuthSessionAsync(url) {
      const back = await system.open(gh.approve(location(await system.open(url))))
      const link = location(await system.open(location(back)))
      returned.push(link)
      return { type: 'success', url: link }
    },
  }
  const app = (tokens: TokenStore = memoryTokens()) => ({
    tokens,
    client: createExpoClient({
      baseURL: BASE,
      tokens,
      callbackURL: APP_LINK,
      browser,
      fetch: jarFetch(auth).fetch,
    }),
  })
  const signUp = (client: ReturnType<typeof app>['client']) =>
    client.$fetch({ path: '/sign-up/email', method: 'POST', body: ADA })
  return { auth, app, mails, system, returned, signUp }
}

describe('expo.linkSocial', () => {
  it('adds the provider to the app user, with nobody signed in to the browser', async () => {
    // Arrange
    const { app, signUp, system } = setup()
    const { client } = app()
    await signUp(client)

    // Act
    const result = await client.expo.linkSocial('github')
    const accounts = await client.$fetch<{ providerId: string }[]>({
      path: '/list-accounts',
      method: 'GET',
    })

    // Assert
    expect(result).toEqual({ data: { status: true }, error: null })
    expect(accounts.data?.map((row) => row.providerId).sort()).toEqual(['credential', 'github'])
    expect(system.has('session_token')).toBe(false)
  })

  it('needs a signed-in app user before any browser opens', async () => {
    // Arrange
    const { app, returned } = setup()

    // Act
    const result = await app().client.expo.linkSocial('github')

    // Assert
    expect(result.error?.code).toBe('UNAUTHORIZED')
    expect(returned).toHaveLength(0)
  })

  it('links nothing when the app link is redeemed without the verifier', async () => {
    // Arrange: the sender of a linking address sees the link, but another app made it.
    const { app, signUp, returned } = setup()
    const { client } = app()
    await signUp(client)
    const caught = createExpoClient({
      baseURL: BASE,
      tokens: memoryTokens(),
      callbackURL: APP_LINK,
      browser: { openAuthSessionAsync: async () => ({ type: 'cancel' }) },
    })
    await client.expo.linkSocial('github')
    const link = new URL(returned[0] ?? '')

    // Act
    const replay = await client.$fetch({
      path: '/expo/link',
      method: 'POST',
      body: {
        code: link.searchParams.get('code'),
        proof: link.searchParams.get('proof'),
        verifier: 'v'.repeat(43),
      },
    })

    // Assert
    expect(await caught.expo.handleLink(link.toString())).toBeNull()
    expect(replay.error?.code).toBe('EXPO_INVALID_CODE')
  })
})

describe('expo.signInMagicLink', () => {
  /** Opens the emailed link in the phone's browser and approves the sign-in there. */
  async function openMail(auth: ReturnType<typeof setup>['auth'], system: SystemBrowser, url = '') {
    const page = await system.open(url)
    const query = new URL(url).searchParams
    expect(page.status).toBe(200)
    const confirm = await auth.handler(
      new Request(`${BASE}/api/auth/magic-link/verify`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', origin: BASE },
        body: query,
      }),
    )
    system.keep(confirm)
    expect(system.has('session_token')).toBe(false)
    return location(await system.open(location(confirm)))
  }

  it('signs the app in when the link opens it, even after a restart', async () => {
    // Arrange
    let saved: string | null = null
    const tokens: TokenStore = {
      ...memoryTokens(),
      getState: async () => saved,
      setState: async (state) => {
        saved = state
      },
    }
    const { auth, app, mails, system } = setup()
    const sent = await app(tokens).client.expo.signInMagicLink({ email: 'bo@example.com' })

    // Act
    const link = await openMail(auth, system, mails[0])
    const { client } = app(tokens)
    const result = await client.expo.handleLink<{ user: { email: string } }>(link)

    // Assert
    expect(sent.data).toEqual({ status: true })
    expect(link.startsWith(`${APP_LINK}?code=`)).toBe(true)
    expect(result?.data?.user.email).toBe('bo@example.com')
    expect(await tokens.get()).not.toBeNull()
    expect(await client.expo.handleLink(link)).toBeNull()
  })

  it('leaves links it did not ask for alone', async () => {
    // Arrange
    const { client } = setup().app()

    // Act, Assert
    expect(await client.expo.handleLink('myapp://settings')).toBeNull()
    expect(await client.expo.handleLink(`${APP_LINK}?code=x`)).toBeNull()
    expect(await client.expo.handleLink('not a link')).toBeNull()
  })
})
