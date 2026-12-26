import { describe, expect, it } from 'vitest'
import { jwt } from '../src'
import { addClient, authorize, call, codeFor, params, provider } from './fixtures/oidc'

const BASE = 'http://app.test'

describe('oidc provider: consent', () => {
  it('asks for consent, then gives a code that names the issuer', async () => {
    // Arrange
    const { auth, cookie } = await provider()
    const { client } = await addClient(auth)
    const { location } = await authorize(auth, await params(client.clientId), cookie)
    const consentRequest = new URL(location, BASE).searchParams.get('consent_request') ?? ''

    // Act
    const info = await call(auth, `/oidc/consent?consent_request=${consentRequest}`, { cookie })
    const answer = await call(auth, '/oidc/consent', {
      cookie,
      json: { consentRequest, accept: true },
    })

    // Assert
    expect(new URL(location, BASE).pathname).toBe('/consent')
    expect(await info.json()).toMatchObject({
      clientName: 'Notes app',
      verified: true,
      redirectOrigin: 'https://client.test',
    })
    const redirect = new URL(((await answer.json()) as { redirectTo: string }).redirectTo)
    expect(redirect.searchParams.get('code')).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(redirect.searchParams.get('state')).toBe('st-123')
    expect(redirect.searchParams.get('iss')).toBe(`${BASE}/api/auth`)
  })

  it('remembers consent, and asks again for a new scope or prompt=consent', async () => {
    // Arrange
    const { auth, cookie } = await provider()
    const { client } = await addClient(auth)
    await codeFor(auth, cookie, await params(client.clientId))

    // Act
    const same = await authorize(auth, await params(client.clientId), cookie)
    const wider = await authorize(
      auth,
      await params(client.clientId, { scope: 'openid notes:read' }),
      cookie,
    )
    const forced = await authorize(
      auth,
      await params(client.clientId, { prompt: 'consent' }),
      cookie,
    )

    // Assert
    expect(new URL(same.location).searchParams.get('code')).toBeTruthy()
    expect(wider.location.startsWith('/consent')).toBe(true)
    expect(forced.location.startsWith('/consent')).toBe(true)
  })

  it('sends access_denied back when the user says no, and the request works once', async () => {
    // Arrange
    const { auth, cookie } = await provider()
    const { client } = await addClient(auth)
    const { location } = await authorize(auth, await params(client.clientId), cookie)
    const consentRequest = new URL(location, BASE).searchParams.get('consent_request') ?? ''

    // Act
    const denied = await call(auth, '/oidc/consent', {
      cookie,
      json: { consentRequest, accept: false },
    })
    const again = await call(auth, '/oidc/consent', {
      cookie,
      json: { consentRequest, accept: true },
    })

    // Assert
    const redirect = new URL(((await denied.json()) as { redirectTo: string }).redirectTo)
    expect(redirect.searchParams.get('error')).toBe('access_denied')
    expect(again.status).toBe(400)
  })

  it('hides a consent request from every other user', async () => {
    // Arrange
    const { auth, cookie } = await provider()
    const { client } = await addClient(auth)
    const { location } = await authorize(auth, await params(client.clientId), cookie)
    const consentRequest = new URL(location, BASE).searchParams.get('consent_request') ?? ''
    const signUp = await call(auth, '/sign-up/email', {
      json: { name: 'Eve', email: 'eve@example.com', password: 'correct horse battery' },
    })
    const eve = signUp.headers
      .getSetCookie()
      .map((h) => h.slice(0, h.indexOf(';')))
      .join('; ')

    // Act
    const read = await call(auth, `/oidc/consent?consent_request=${consentRequest}`, {
      cookie: eve,
    })
    const answer = await call(auth, '/oidc/consent', {
      cookie: eve,
      json: { consentRequest, accept: true },
    })
    const signedOut = await call(auth, '/oidc/consent', { json: { consentRequest, accept: true } })

    // Assert
    expect(read.status).toBe(400)
    expect(answer.status).toBe(400)
    expect(signedOut.status).toBe(401)
  })

  it('skips the consent page for a first-party client', async () => {
    // Arrange
    const { auth, cookie } = await provider()
    const { client } = await addClient(auth, 'confidential', { skipConsent: true })

    // Act
    const { location } = await authorize(auth, await params(client.clientId), cookie)

    // Assert
    expect(new URL(location).searchParams.get('code')).toBeTruthy()
  })

  it('is marked for step-up, as it hands out lasting access', async () => {
    // Arrange
    const plugin = jwt({ oidcProvider: { loginPage: '/sign-in', consentPage: '/consent' } })

    // Act
    const marked = Object.values(plugin.endpoints ?? {}).filter(({ config }) => config.stepUp)

    // Assert
    expect(marked.map(({ path, config }) => `${config.method} ${path}`)).toEqual([
      'POST /oidc/consent',
    ])
  })
})
