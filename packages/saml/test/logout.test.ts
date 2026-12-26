import { twoFactor } from '@authward/plugins'
import { describe, expect, it } from 'vitest'
import { Browser, samlApp } from './fixtures/app'
import { keyPair } from './fixtures/idp'
import {
  type LogoutInput,
  logoutRequestXml,
  logoutResponseXml,
  messageIn,
  redirectQuery,
} from './fixtures/slo'

const IDP_SLO = 'https://idp.test/slo'

async function signedIn() {
  const { privateKey, cert } = await keyPair('sp.test')
  const app = await samlApp({ signingKeys: [{ privateKey, certificate: cert }] })
  await app.setUp({ idpSloUrl: IDP_SLO })
  const slo = app.acs.replace('/acs/', '/slo/')
  const { browser } = await app.signIn()
  const request = (input: Partial<LogoutInput> = {}) => {
    const full = { destination: slo, ...input }
    return `/saml/slo/acme?${redirectQuery(app.idp, 'SAMLRequest', logoutRequestXml(app.idp, full), full)}`
  }
  const signedOut = async (one = browser) => (await app.sessionOf(one)) === null
  return { ...app, slo, browser, request, signedOut }
}

describe('logout that starts at the identity provider', () => {
  it('ends the session it names and answers with a signed response', async () => {
    // Arrange
    const app = await signedIn()

    // Act
    const answer = await app.browser.call(app.request({ sessionIndex: '_session1', relay: 'r1' }))

    // Assert
    const location = answer.headers.get('location') ?? ''
    expect(answer.status).toBe(303)
    expect(location.startsWith(IDP_SLO)).toBe(true)
    expect(new URL(location).searchParams.get('RelayState')).toBe('r1')
    expect(new URL(location).searchParams.get('Signature')).toBeTruthy()
    expect(messageIn(location, 'SAMLResponse')).toContain('status:Success')
    expect(await app.signedOut()).toBe(true)
    expect(app.events.map((event) => event.type)).toContain('saml.logout')
  })

  it('works as a form post, which brings no cookies', async () => {
    // Arrange
    const app = await signedIn()
    const xml = logoutRequestXml(app.idp, { destination: app.slo })
    const SAMLRequest = Buffer.from(app.idp.sign(xml, 'LogoutRequest', {})).toString('base64')

    // Act
    const answer = await new Browser(app.auth).call('/saml/slo/acme', { form: { SAMLRequest } })

    // Assert
    expect(answer.headers.get('location')?.startsWith(IDP_SLO)).toBe(true)
    expect(await app.signedOut()).toBe(true)
  })

  it('ends only the listed session, or all of the user when none is listed', async () => {
    // Arrange
    const app = await signedIn()
    const other = (await app.signIn({ sessionIndex: '_session2' })).browser
    const bob = (await app.signIn({ email: 'bob@acme.com' })).browser

    // Act
    await new Browser(app.auth).call(app.request({ sessionIndex: '_session2' }))
    const afterOne = [await app.signedOut(), await app.signedOut(other)]
    await new Browser(app.auth).call(app.request())

    // Assert
    expect(afterOne).toEqual([false, true])
    expect([await app.signedOut(), await app.signedOut(bob)]).toEqual([true, false])
  })

  it('refuses unsigned, forged, weak, misaddressed, foreign and old requests', async () => {
    // Arrange
    const app = await signedIn()
    const attempts: Partial<LogoutInput>[] = [
      { sign: false },
      { key: await keyPair('attacker.test') },
      { sigAlg: 'http://www.w3.org/2000/09/xmldsig#rsa-sha1' },
      { destination: 'https://staging.test/saml/slo/acme' },
      { issuer: 'https://idp.test/other' },
      { age: 3600 },
      { age: -3600 },
    ]

    // Act
    const answers: string[] = []
    for (const attempt of attempts) {
      const answer = await app.browser.call(app.request(attempt))
      answers.push(answer.headers.get('location') ?? String(answer.status))
    }

    // Assert
    expect(answers.some((location) => location.startsWith(IDP_SLO))).toBe(false)
    expect(await app.signedOut()).toBe(false)
  })

  it('accepts a request once', async () => {
    // Arrange
    const app = await signedIn()
    const request = app.request()
    await app.browser.call(request)
    const { browser } = await app.signIn()

    // Act
    const replay = await browser.call(request)

    // Assert
    expect(replay.headers.get('location')).toContain('/saml/logout/done?error=')
    expect(await app.signedOut(browser)).toBe(false)
  })

  it('refuses a request whose user was changed after signing, and a login response', async () => {
    // Arrange
    const app = await signedIn()
    const xml = logoutRequestXml(app.idp, { destination: app.slo, nameId: 'eve@acme.com' })
    const tampered = app.idp.sign(xml, 'LogoutRequest', {}).replace('eve@', 'ada@')
    const post = (form: Record<string, string>) => app.browser.call('/saml/slo/acme', { form })
    const login = app.idp.response({ acs: app.acs, audience: app.audience, sign: 'both' })

    // Act
    const changed = await post({ SAMLRequest: Buffer.from(tampered).toString('base64') })
    const wrongKind = await post({ SAMLResponse: login })

    // Assert
    for (const answer of [changed, wrongKind])
      expect(answer.headers.get('location')).toContain('error=saml_invalid_logout')
    expect(await app.signedOut()).toBe(false)
  })
})

describe('logout that starts here', () => {
  it('ends the session at once, then sends the browser there and back', async () => {
    // Arrange
    const app = await signedIn()

    // Act
    const started = await app.browser.json<{ url: string; redirect: boolean }>('/saml/logout', {
      callbackURL: '/bye',
    })
    const ended = await app.signedOut()
    const xml = messageIn(started.data.url, 'SAMLRequest')
    const inResponseTo = /\bID="([^"]+)"/.exec(xml)?.[1] ?? ''
    const response = logoutResponseXml(app.idp, { destination: app.slo, inResponseTo })
    const query = redirectQuery(app.idp, 'SAMLResponse', response)
    const back = await app.browser.call(`/saml/slo/acme?${query}`)
    const done = await app.browser.call(back.headers.get('location') ?? '')
    const replay = await app.browser.call(`/saml/slo/acme?${query}`)

    // Assert
    expect(started.data.url.startsWith(IDP_SLO)).toBe(true)
    expect(new URL(started.data.url).searchParams.get('Signature')).toBeTruthy()
    expect(xml).toContain('ada@acme.com')
    expect(xml).toContain('_session1')
    expect(ended).toBe(true)
    expect(done.headers.get('location')).toBe('/bye')
    expect(replay.headers.get('location')).toContain('error=saml_invalid_logout')
  })

  it('stays local when the session or the connection has no single logout', async () => {
    // Arrange
    const app = await samlApp()
    await app.setUp()
    const { browser } = await app.signIn()

    // Act
    const started = await browser.json<{ url: string }>('/saml/logout', { callbackURL: '/bye' })
    const evil = await (await app.signIn()).browser.json<{ code: string }>('/saml/logout', {
      callbackURL: 'https://evil.test/',
    })

    // Assert
    expect(started.data.url).toBe('/bye')
    expect(await app.sessionOf(browser)).toBeNull()
    expect(evil.data.code).toBe('INVALID_CALLBACK_URL')
  })

  it('forgets the identity provider session on an ordinary sign-out', async () => {
    // Arrange
    const app = await signedIn()
    const { store } = await app.context()
    const before = await store.count('samlSession')

    // Act
    await app.browser.json('/sign-out', {})

    // Assert
    expect([before, await store.count('samlSession')]).toEqual([1, 0])
  })
})

describe('SAML with a second factor and required SSO', () => {
  it('keeps both the proof of SSO and the logout link through the challenge', async () => {
    // Arrange
    const codes: string[] = []
    const { privateKey, cert } = await keyPair('sp.test')
    const app = await samlApp({ signingKeys: [{ privateKey, certificate: cert }] }, [
      twoFactor({ method: 'email-otp', otp: { sendCode: ({ code }) => void codes.push(code) } }),
    ])
    const { organizationId } = await app.setUp({ idpSloUrl: IDP_SLO })
    const initial = await app.signIn()
    await app.auth.api.setOrganizationSettings({
      body: { organizationId, settings: { requireSso: true } },
    })
    const enabled = await initial.browser.json('/two-factor/enable', {})
    expect(enabled.status).toBe(200)
    const slo = app.acs.replace('/acs/', '/slo/')

    // Act
    const { browser, location } = await app.signIn()
    if (codes.length === 0) await browser.json('/two-factor/send-otp', {})
    const passed = await browser.json('/two-factor/verify', { code: codes.at(-1) })
    const opened = await browser.call(`/organization/list-members?organizationId=${organizationId}`)
    const xml = logoutRequestXml(app.idp, { destination: slo })
    await new Browser(app.auth).call(`/saml/slo/acme?${redirectQuery(app.idp, 'SAMLRequest', xml)}`)

    // Assert
    expect(location).toContain('challenge=')
    expect([passed.status, opened.status]).toEqual([200, 200])
    expect(await app.sessionOf(browser)).toBeNull()
  })
})
