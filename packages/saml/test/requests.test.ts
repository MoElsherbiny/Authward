import { createVerify, X509Certificate } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { SignedXml } from 'xml-crypto'
import { parseIdpMetadata, saml } from '../src/index'
import { Browser, samlApp } from './fixtures/app'
import { keyPair, requestIdOf } from './fixtures/idp'

const signingKey = async (name = 'sp.test') => {
  const { privateKey, cert } = await keyPair(name)
  return { privateKey, certificate: cert }
}
const body64 = (pem: string) => pem.replace(/-----[^-]+-----|\s/g, '')

describe('signed sign-in requests', () => {
  it('signs a request in a URL with the first key', async () => {
    // Arrange
    const [key, next] = [await signingKey(), await signingKey('next.test')]
    const app = await samlApp({ signingKeys: [key, next] })
    await app.setUp({ signRequests: true })

    // Act
    const { url } = await app.start()

    // Assert
    const query = new URL(url).search.slice(1)
    const [signed = ''] = query.split('&Signature=')
    const signature = new URL(url).searchParams.get('Signature') ?? ''
    expect(signed).toContain('rsa-sha256')
    expect(
      createVerify('RSA-SHA256').update(signed).verify(key.certificate, signature, 'base64'),
    ).toBe(true)
    const metadata = await (await new Browser(app.auth).call('/saml/metadata/acme')).text()
    expect(metadata).toContain('AuthnRequestsSigned="true"')
    for (const { certificate } of [key, next])
      expect(metadata.replace(/\s/g, '')).toContain(body64(certificate))
  })

  it('posts a signed request from its own page when the provider takes only forms', async () => {
    // Arrange
    const key = await signingKey()
    const app = await samlApp({ signingKeys: [key] })
    await app.setUp({ signRequests: true, idpSsoBinding: 'post' })
    const browser = new Browser(app.auth)
    const started = await browser.json<{ url: string }>('/sign-in/saml', { email: 'ada@acme.com' })

    // Act
    const page = await browser.call(started.data.url)
    const again = await browser.call(started.data.url)
    const html = await page.text()
    const field = (name: string) => new RegExp(`name="${name}" value="([^"]+)"`).exec(html)?.[1]
    const xml = Buffer.from(field('SAMLRequest') ?? '', 'base64').toString('utf8')
    const requestId = /\bID="([^"]+)"/.exec(xml)?.[1] ?? ''
    const response = app.idp.response({
      acs: app.acs,
      audience: app.audience,
      inResponseTo: requestId,
    })
    const done = await app.post(browser, response, field('RelayState'))

    // Assert
    expect(
      started.data.url.startsWith(`${app.acs.replace('/saml/acs/acme', '')}/saml/post/acme`),
    ).toBe(true)
    expect(html).toContain(`action="${app.idp.ssoUrl}"`)
    expect(page.headers.get('content-security-policy')).toContain("default-src 'none'")
    expect(again.status).toBe(200)
    const verifier = new SignedXml({ publicCert: key.certificate })
    const signature = /<(?:\w+:)?Signature[\s\S]*<\/(?:\w+:)?Signature>/.exec(xml)?.[0] ?? ''
    verifier.loadSignature(signature)
    expect(verifier.checkSignature(xml)).toBe(true)
    expect(done.location).toBe('/')
    expect((await app.sessionOf(browser))?.user.email).toBe('ada@acme.com')
  })

  it('refuses a post page that was made up or is for another connection', async () => {
    // Arrange
    const app = await samlApp()
    await app.setUp({ idpSsoBinding: 'post' })

    // Act
    const forged = await new Browser(app.auth).call('/saml/post/acme?request=forged')

    // Assert
    expect(forged.status).toBe(404)
  })

  it('reads what the provider wants from its metadata, and says so when a key is missing', async () => {
    // Arrange
    const app = await samlApp()
    const service = (name: string, binding: string, path: string) =>
      `<md:${name} Binding="urn:oasis:names:tc:SAML:2.0:bindings:${binding}" Location="https://idp.test/${path}"/>`
    const xml = `<md:EntityDescriptor xmlns:md="urn:oasis:names:tc:SAML:2.0:metadata" xmlns:ds="http://www.w3.org/2000/09/xmldsig#" entityID="https://idp.test/acme"><md:IDPSSODescriptor WantAuthnRequestsSigned="true" protocolSupportEnumeration="urn:oasis:names:tc:SAML:2.0:protocol"><md:KeyDescriptor use="signing"><ds:KeyInfo><ds:X509Data><ds:X509Certificate>${body64(app.idp.key.cert)}</ds:X509Certificate></ds:X509Data></ds:KeyInfo></md:KeyDescriptor>${service('SingleLogoutService', 'HTTP-Redirect', 'slo')}${service('SingleSignOnService', 'HTTP-POST', 'post')}</md:IDPSSODescriptor></md:EntityDescriptor>`

    // Act
    const parsed = parseIdpMetadata(xml)
    const setUp = app.setUp({ ...parsed })

    // Assert
    expect(parsed).toMatchObject({
      idpSsoUrl: 'https://idp.test/post',
      idpSsoBinding: 'post',
      signRequests: true,
      idpSloUrl: 'https://idp.test/slo',
    })
    await expect(setUp).rejects.toMatchObject({ code: 'SAML_SIGNING_KEY_REQUIRED' })
  })

  it('refuses keys that do not work at start-up, without quoting them', async () => {
    // Arrange
    const [one, two] = [await signingKey(), await signingKey()]
    const mixed = { privateKey: one.privateKey, certificate: two.certificate }

    // Act & Assert
    expect(new X509Certificate(one.certificate).subject).toContain('sp.test')
    expect(() => saml({ signingKeys: [mixed] })).toThrow(/does not belong/)
    expect(() => saml({ signingKeys: [{ ...one, privateKey: 'SECRET' }] })).toThrow(/in PEM/)
    expect(() => saml({ signingKeys: [{ ...one, privateKey: 'SECRET' }] })).not.toThrow(/SECRET/)
  })
})

describe('where a response was sent', () => {
  it.each([
    ['a Recipient of another app', { recipient: 'https://staging.test/saml/acs/acme' }],
    ['no Recipient', { recipient: null }],
    ['a Destination of another app', { destination: 'https://staging.test/saml/acs/acme' }],
    ['no Destination on a signed response', { destination: null, sign: 'both' as const }],
  ])('refuses %s', async (_name, tweak) => {
    // Arrange
    const app = await samlApp()
    await app.setUp()

    // Act
    const result = await app.signIn(tweak)

    // Assert
    expect(result.next).toContain('error=saml_invalid_response')
    expect(await app.sessionOf(result.browser)).toBeNull()
  })

  it('accepts a response with no Destination when only the assertion is signed', async () => {
    // Arrange
    const app = await samlApp()
    await app.setUp()

    // Act
    const result = await app.signIn({ destination: null })

    // Assert
    expect(result.location).toBe('/')
  })
})

describe('landing after a sign-in from the identity provider', () => {
  const land = async (extra: Record<string, unknown>, relay?: string) => {
    const app = await samlApp()
    await app.setUp({ allowIdpInitiated: true, ...extra })
    const response = app.idp.response({ acs: app.acs, audience: app.audience })
    return (await app.post(new Browser(app.auth), response, relay)).location
  }

  it('goes where the connection says, and ignores RelayState unless allowed', async () => {
    // Act & Assert
    expect(await land({}, '/from-idp')).toBe('/')
    expect(await land({ idpInitiatedURL: '/apps' }, '/from-idp')).toBe('/apps')
    expect(await land({ relayStateAsURL: true }, '/from-idp')).toBe('/from-idp')
  })

  it('never follows RelayState to a site that is not trusted', async () => {
    // Act & Assert
    for (const relay of ['https://evil.test/', '//evil.test', 'javascript:alert(1)'])
      expect(await land({ relayStateAsURL: true, idpInitiatedURL: '/apps' }, relay)).toBe('/apps')
  })

  it('refuses to save a landing page on another site', async () => {
    // Arrange
    const app = await samlApp()

    // Act & Assert
    await expect(app.setUp({ idpInitiatedURL: 'https://evil.test/' })).rejects.toMatchObject({
      code: 'INVALID_CALLBACK_URL',
    })
  })
})

describe('roles from groups', () => {
  it('follow the groups only when the provider sent the attribute', async () => {
    // Arrange
    const app = await samlApp()
    await app.setUp()
    const { store } = await app.context()
    const role = async () => {
      const user = await store.findOne<{ id: string }>('user', [
        { field: 'email', value: 'ada@acme.com' },
      ])
      const where = [{ field: 'userId', value: user?.id }]
      return (await store.findOne<{ role: string }>('member', where))?.role
    }

    // Act
    await app.signIn({ groups: ['admins'] })
    const first = await role()
    await app.signIn({ withoutGroups: true })
    const withoutAttribute = await role()
    await app.signIn({ groups: [] })

    // Assert
    expect([first, withoutAttribute, await role()]).toEqual(['admin', 'admin', 'member'])
    expect(requestIdOf((await app.start()).url)).toMatch(/^_/)
  })
})
