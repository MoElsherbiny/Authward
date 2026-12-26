import { generateKeyPairSync } from 'node:crypto'
import { createAuth } from '@authward/core'
import { memoryAdapter } from '@authward/memory'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { certificateExpiry, saml } from '../src/index'
import { linkSession } from '../src/session-link'
import { Browser, samlApp } from './fixtures/app'
import { keyPair } from './fixtures/idp'
import { logoutRequestXml, messageIn, redirectQuery } from './fixtures/slo'

afterEach(() => void vi.useRealTimers())

const IDP_SLO = 'https://idp.test/slo'
const spKey = async () => {
  const { privateKey, cert } = await keyPair('sp.test')
  return { privateKey, certificate: cert }
}

describe('single logout at the edges', () => {
  it('still ends sessions for the provider when this app has no signing key', async () => {
    // Arrange
    const app = await samlApp()
    await app.setUp({ idpSloUrl: IDP_SLO })
    const { browser } = await app.signIn()
    const slo = app.acs.replace('/acs/', '/slo/')
    const query = redirectQuery(
      app.idp,
      'SAMLRequest',
      logoutRequestXml(app.idp, { destination: slo }),
    )

    // Act
    const answer = await new Browser(app.auth).call(`/saml/slo/acme?${query}`)

    // Assert
    const location = answer.headers.get('location') ?? ''
    expect(location.startsWith(IDP_SLO)).toBe(true)
    expect(new URL(location).searchParams.has('Signature')).toBe(false)
    expect(await app.sessionOf(browser)).toBeNull()
  })

  it('answers messages for unknown connections, and broken ones, with an error page', async () => {
    // Arrange
    const app = await samlApp()
    await app.setUp()
    const browser = new Browser(app.auth)
    const query = 'SAMLRequest=bm90LWRlZmxhdGVk&SigAlg=x&Signature=y'

    // Act
    const unknown = await browser.call(`/saml/slo/nobody?${query}`)
    const broken = await browser.call(`/saml/slo/acme?${query}`)
    const both = await browser.call(`/saml/slo/acme?${query}&SAMLResponse=x`)
    const done = await browser.call('/saml/logout/done?error=saml_invalid_logout')

    // Assert
    expect(unknown.headers.get('location')).toContain('error=saml_not_found')
    expect(broken.headers.get('location')).toContain('error=saml_invalid_logout')
    expect(both.status).toBe(400)
    expect(done.headers.get('location')).toBe('/?error=saml_invalid_logout')
  })

  it('names the user exactly as the provider did', async () => {
    // Arrange
    const app = await samlApp({ signingKeys: [await spKey()] })
    const { connection } = await app.setUp({ idpSloUrl: IDP_SLO })
    const { browser } = await app.signIn()
    const context = await app.context()
    const session = await context.store.findOne<{ id: string; userId: string }>('session', [
      { field: 'userId', value: (await app.sessionOf(browser))?.user.id },
    ])
    const result = {
      connectionId: connection.id,
      subject: 'x',
      email: undefined,
      name: undefined,
      groups: null,
      inResponseTo: undefined,
      relay: undefined,
      nameIdFormat: undefined,
      sessionIndex: undefined,
    }
    await context.store.deleteMany('samlSession', [])
    const names = { nameId: 'opaque-7', nameQualifier: 'idp', spNameQualifier: 'sp' }
    await linkSession(context, { ...result, ...names, nameId: undefined }, 'nobody', 'none')
    await linkSession(context, { ...result, ...names }, session?.userId ?? '', session?.id ?? '')

    // Act
    const { data } = await browser.json<{ url: string; redirect: boolean }>('/saml/logout', {
      disableRedirect: true,
    })

    // Assert
    const xml = messageIn(data.url, 'SAMLRequest')
    expect(data.redirect).toBe(false)
    expect(xml).toContain('NameQualifier="idp"')
    expect(xml).toContain('SPNameQualifier="sp"')
    expect(xml).toContain('opaque-7')
  })

  it('forgets where to go once the answer takes too long', async () => {
    // Arrange
    const app = await samlApp({ signingKeys: [await spKey()] })
    await app.setUp({ idpSloUrl: IDP_SLO })
    const { browser } = await app.signIn()
    await browser.json('/saml/logout', { callbackURL: '/bye' })
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 3_600_000 })

    // Act
    const done = await browser.call('/saml/logout/done')

    // Assert
    expect(done.headers.get('location')).toBe('/')
  })
})

describe('late and unreadable values', () => {
  it('refuses a sign-in whose cookie ran out, and has no date for a broken certificate', async () => {
    // Arrange
    const app = await samlApp()
    await app.setUp()
    const begun = await app.start()
    const response = app.idp.response({
      acs: app.acs,
      audience: app.audience,
      inResponseTo: begun.requestId,
    })
    const acs = await begun.browser.call('/saml/acs/acme', {
      form: { SAMLResponse: response, RelayState: begun.relay },
    })
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 601_000 })

    // Act
    const done = await begun.browser.call(acs.headers.get('location') ?? '')
    const stranger = await begun.browser.call('/saml/complete/acme')

    // Assert
    expect(done.headers.get('location')).toContain('/error?error=saml_')
    expect(stranger.headers.get('location')).toContain('error=saml_not_found')
    expect(certificateExpiry('not a certificate')).toBeNull()
  })
})

describe('start-up checks', () => {
  it('refuses weak keys, too many keys and a missing organization plugin', async () => {
    // Arrange
    const key = await spKey()
    const pem = { type: 'pkcs8', format: 'pem' } as const
    const weak = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export(pem)
    const alone = createAuth({
      secret: 'k9X2mQ7vL4pR8sT1wY6zA3bC5dE0fG2hJ7nM',
      database: memoryAdapter(),
      plugins: [saml()],
    })

    // Act & Assert
    expect(() => saml({ signingKeys: [{ ...key, privateKey: String(weak) }] })).toThrow(/2048 bits/)
    expect(() => saml({ signingKeys: [key, key, key, key] })).toThrow(/at most 3/)
    await expect(alone.$context).rejects.toThrow(/organization plugin/)
  })
})
