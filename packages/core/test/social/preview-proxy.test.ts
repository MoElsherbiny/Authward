import { afterEach, describe, expect, it } from 'vitest'
import { createAuth } from '../../src/create-auth'
import { clearJwksCache } from '../../src/oauth/id-token'
import type { OAuthProxyOptions } from '../../src/options/social-types'
import { google } from '../../src/social-providers'
import { fakeAdapter, TEST_SECRET } from '../fixtures/fake-adapter'
import { MockProvider } from '../fixtures/mock-provider'
import { cookiesFrom } from '../fixtures/oauth-auth'
import { PROVIDER_CASES } from '../fixtures/provider-cases'

afterEach(clearJwksCache)

const PRODUCTION = 'https://app.example.com'
const PREVIEW = 'https://app-git-fix-acme.vercel.app'
const ada = { sub: '7', email: 'ada@example.com', emailVerified: true, name: 'Ada' }
const proxy: OAuthProxyOptions = {
  productionURL: PRODUCTION,
  secret: 'Tr5Yb8Nq2Lw9Xc4Kd7Mz1Pf6Gh3Js0VaE',
  previewOrigins: ['https://*-acme.vercel.app'],
}

/** Production and one preview: separate databases and secrets, one shared proxy secret. */
function deployments(preview: Partial<OAuthProxyOptions> = {}, origin = PREVIEW) {
  const routes = PROVIDER_CASES.find((item) => item.id === 'google')?.routes
  if (!routes) throw new Error('no google case')
  const mock = new MockProvider(routes)
  const deploy = (baseURL: string, secret: string, oauthProxy: OAuthProxyOptions) =>
    createAuth({
      secret,
      baseURL,
      database: fakeAdapter(),
      oauthProxy,
      socialProviders: [google({ clientId: mock.clientId, clientSecret: mock.clientSecret })],
      advanced: { fetch: mock.fetch },
    })
  return {
    mock,
    origin,
    production: deploy(PRODUCTION, TEST_SECRET, proxy),
    preview: deploy(origin, 'Zq8Wn3Lp6Rt1Vy4Bx7Cm2Dk5Fh9Gj0Hs3Ka8', { ...proxy, ...preview }),
  }
}

type App = ReturnType<typeof deployments>

async function start({ preview, origin, mock }: App) {
  const response = await preview.handler(
    new Request(`${origin}/api/auth/sign-in/social`, {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify({ provider: 'google', callbackURL: '/in', errorCallbackURL: '/no' }),
    }),
  )
  const { url } = (await response.json()) as { url: string }
  return { cookie: cookiesFrom(response), back: await mock.approve(url, ada) }
}

const locationOf = (response: Response) => response.headers.get('location') ?? ''
const FAILED = `${PRODUCTION}/api/auth/error?error=state_mismatch`

describe('social sign-in on a preview deployment', () => {
  it('goes through the production callback and finishes on the preview', async () => {
    // Arrange
    const app = deployments()
    const { cookie, back } = await start(app)

    // Act
    const forwarded = locationOf(await app.production.handler(new Request(back)))
    const done = await app.preview.handler(new Request(forwarded, { headers: { cookie } }))

    // Assert
    expect(back.origin).toBe(PRODUCTION)
    expect(new URL(forwarded).origin).toBe(PREVIEW)
    expect(locationOf(done)).toBe('/in')
    expect(done.headers.get('set-cookie')).toContain('session_token=')
  })

  it('forwards each state once', async () => {
    // Arrange
    const app = deployments()
    const { back } = await start(app)
    await app.production.handler(new Request(back))

    // Act
    const again = await app.production.handler(new Request(back))
    const paddedUrl = new URL(back)
    paddedUrl.searchParams.set('state', `${back.searchParams.get('state') ?? ''}==`)
    const padded = await app.production.handler(new Request(paddedUrl))

    // Assert
    expect(locationOf(again)).toBe(FAILED)
    expect(locationOf(padded)).toBe(FAILED)
  })

  it('never forwards to an origin off the list, or for a state another secret sealed', async () => {
    // Arrange
    const stranger = deployments({}, 'https://evil.vercel.app')
    const forged = deployments({ secret: 'Aa1Bb2Cc3Dd4Ee5Ff6Gg7Hh8Ii9Jj0Kk1L' })
    const urls = [await start(stranger), await start(forged)].map(({ back }) => back)

    // Act
    const results = await Promise.all(
      [stranger, forged].map((app, i) =>
        app.production.handler(new Request(urls[i] ?? PRODUCTION)).then(locationOf),
      ),
    )

    // Assert
    expect(results).toEqual([FAILED, FAILED])
  })

  it('is useless to someone who only has the callback link', async () => {
    // Arrange
    const app = deployments()
    const { back } = await start(app)
    const forwarded = locationOf(await app.production.handler(new Request(back)))

    // Act
    const response = await app.preview.handler(new Request(forwarded))

    // Assert
    expect(locationOf(response)).toContain('error=state_mismatch')
  })

  it('refuses a list that would trust every site on a shared host', () => {
    // Act
    const make = () => deployments({ previewOrigins: ['https://*.vercel.app'] })

    // Assert
    expect(make).toThrow('oauthProxy.previewOrigins[0]')
  })
})
