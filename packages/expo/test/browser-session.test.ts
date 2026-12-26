import { multiSession, twoFactor } from '@authward/plugins'
import { describe, expect, it } from 'vitest'
import { createPkcePair, webCrypto } from '../src/index'
import { APP_LINK, BASE, expoAuth, location, post, SystemBrowser } from './harness'

type Setup = ReturnType<typeof expoAuth>
const PASSWORD = 'correct horse battery staple'
const codeOf = (link: string) => new URL(link).searchParams.get('code') ?? ''

const authorizeURL = (challenge: string) =>
  `${BASE}/api/auth/expo/authorize?${new URLSearchParams({
    provider: 'github',
    callback: APP_LINK,
    challenge,
  })}`

/** Sends a form post from a page of the website, in this browser. */
async function pagePost(auth: Setup['auth'], browser: SystemBrowser, path: string, body: unknown) {
  const cookie = [...browser.cookies].map(([name, value]) => `${name}=${value}`).join('; ')
  const response = await post(auth, path, body, { cookie })
  browser.keep(response)
  return response
}

/** Signs in to the website with GitHub, in this browser. */
async function websiteSignIn({ auth, gh }: Setup, browser: SystemBrowser) {
  const start = await pagePost(auth, browser, '/sign-in/social', {
    provider: 'github',
    callbackURL: '/home',
  })
  await browser.open(gh.approve(((await start.json()) as { url: string }).url))
}

async function whoIs(browser: SystemBrowser) {
  const response = await browser.open(`${BASE}/api/auth/get-session`)
  return (await response.json()) as { session: { id: string }; user: { id: string } } | null
}

describe('an app sign-in in the browser someone uses for the website', () => {
  it.each([
    ['without multiSession', []],
    ['with multiSession', [multiSession()]],
  ])('keeps the website signed in, %s', async (_name, plugins) => {
    // Arrange
    const server = expoAuth(undefined, { plugins })
    const browser = new SystemBrowser(server.auth)
    await websiteSignIn(server, browser)
    const before = await whoIs(browser)
    const pair = await createPkcePair(webCrypto())

    // Act
    const start = await browser.open(authorizeURL(pair.challenge))
    const back = await browser.open(server.gh.approve(location(start)))
    const finish = await browser.open(location(back))
    const exchange = await post(server.auth, '/expo/exchange', {
      code: codeOf(location(finish)),
      verifier: pair.verifier,
    })
    const after = await whoIs(browser)
    const rows = await (await server.auth.$context).store.findMany('session', {})

    // Assert
    expect(back.headers.get('set-auth-token')).toBeNull()
    expect(exchange.status).toBe(200)
    expect(before).not.toBeNull()
    expect(after?.session.id).toBe(before?.session.id)
    expect(rows).toHaveLength(2)
    expect(browser.has('expo_session')).toBe(false)
  })

  it('leaves a browser with nobody signed in as it was', async () => {
    // Arrange
    const { auth, gh } = expoAuth()
    const browser = new SystemBrowser(auth)
    const { challenge } = await createPkcePair(webCrypto())

    // Act
    const start = await browser.open(authorizeURL(challenge))
    const back = await browser.open(gh.approve(location(start)))

    // Assert
    expect(browser.has('session_token')).toBe(false)
    expect(location(await browser.open(location(back)))).toContain(`${APP_LINK}?code=`)
  })
})

describe('an app sign-in with two-factor on the web page', () => {
  function server() {
    const codes: string[] = []
    const setup = expoAuth(
      { schemes: ['myapp'], twoFactorPage: '/auth/two-factor' },
      {
        emailAndPassword: { enabled: true },
        plugins: [
          multiSession(),
          twoFactor({
            method: 'email-otp',
            otp: { sendCode: ({ code }) => void codes.push(code) },
          }),
        ],
      },
    )
    return { ...setup, codes }
  }

  it('finishes on the app and keeps the website session', async () => {
    // Arrange
    const setup = server()
    const { auth, gh, codes } = setup
    const browser = new SystemBrowser(auth)
    await websiteSignIn(setup, browser)
    await pagePost(auth, browser, '/two-factor/enable', { method: 'email-otp' })
    const before = await whoIs(browser)
    const pair = await createPkcePair(webCrypto())

    // Act
    const start = await browser.open(authorizeURL(pair.challenge))
    const back = await browser.open(gh.approve(location(start)))
    const page = await browser.open(location(back))
    const verify = await pagePost(auth, browser, '/two-factor/verify', { code: codes.at(-1) })
    const next = new URL(location(page), BASE).searchParams.get('next') ?? ''
    const finish = await browser.open(next)
    const exchange = await post(auth, '/expo/exchange', {
      code: codeOf(location(finish)),
      verifier: pair.verifier,
    })

    // Assert
    expect(verify.status).toBe(200)
    expect(verify.headers.get('set-auth-token')).toBeNull()
    expect(exchange.status).toBe(200)
    expect((await whoIs(browser))?.session.id).toBe(before?.session.id)
  })

  it('does not take over a later website sign-in after the app flow was given up', async () => {
    // Arrange
    const setup = server()
    const { auth, gh, codes } = setup
    const browser = new SystemBrowser(auth)
    await websiteSignIn(setup, browser)
    await pagePost(auth, browser, '/two-factor/enable', { method: 'email-otp' })
    await pagePost(auth, browser, '/sign-out', {})
    const start = await browser.open(authorizeURL((await createPkcePair(webCrypto())).challenge))
    await browser.open(location(await browser.open(gh.approve(location(start)))))

    // Act: a fresh sign-in on the website, while the flow cookie is still there.
    await websiteSignIn(setup, browser)
    const verify = await pagePost(auth, browser, '/two-factor/verify', { code: codes.at(-1) })

    // Assert
    expect(browser.has('expo_flow')).toBe(true)
    expect(verify.status).toBe(200)
    expect(await whoIs(browser)).not.toBeNull()
  })

  it('works for a password sign-in on the website too', async () => {
    // Arrange
    const { auth } = server()
    const browser = new SystemBrowser(auth)
    await browser.open(authorizeURL((await createPkcePair(webCrypto())).challenge))

    // Act
    await pagePost(auth, browser, '/sign-up/email', {
      name: 'Bo',
      email: 'bo@example.com',
      password: PASSWORD,
    })

    // Assert
    expect(await whoIs(browser)).not.toBeNull()
  })
})
