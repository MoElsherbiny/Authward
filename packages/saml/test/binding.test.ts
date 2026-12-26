import { describe, expect, it } from 'vitest'
import { Browser, samlApp } from './fixtures/app'
import { keyPair } from './fixtures/idp'

describe('SAML sign-in rules', () => {
  it('refuses IdP-initiated sign-in unless the connection allows it', async () => {
    // Arrange
    const app = await samlApp()
    await app.setUp()
    const browser = new Browser(app.auth)

    // Act
    const landed = await app.post(
      browser,
      app.idp.response({ acs: app.acs, audience: app.audience }),
    )

    // Assert
    expect(landed.location).toContain('error=saml_invalid_response')
    expect(await app.sessionOf(browser)).toBeNull()
  })

  it('accepts IdP-initiated sign-in once when allowed, and refuses a replay of it', async () => {
    // Arrange
    const app = await samlApp()
    await app.setUp({ allowIdpInitiated: true })
    const response = app.idp.response({ acs: app.acs, audience: app.audience })
    const first = new Browser(app.auth)
    const second = new Browser(app.auth)

    // Act
    const landed = await app.post(first, response)
    const replayed = await app.post(second, response)

    // Assert
    expect(landed.location).toBe('/')
    expect((await app.sessionOf(first))?.user.email).toBe('ada@acme.com')
    expect(replayed.location).toContain('error=saml_invalid_response')
    expect(await app.sessionOf(second)).toBeNull()
  })

  it('refuses an email outside the organization verified domains', async () => {
    // Arrange
    const app = await samlApp()
    await app.setUp()

    // Act
    const result = await app.signIn({ email: 'mallory@other.test' })

    // Assert
    expect(result.location).toContain('error=saml_email_not_allowed')
    expect(await app.sessionOf(result.browser)).toBeNull()
  })

  it('refuses an email on a domain another organization verified', async () => {
    // Arrange
    const app = await samlApp()
    await app.setUp()
    const globex = await app.organizationOf('Globex', 'owner@globex.test')
    await app.verifyDomain(globex, 'globex.test')

    // Act
    const result = await app.signIn({ email: 'boss@globex.test' })

    // Assert
    expect(result.location).toContain('error=saml_email_not_allowed')
  })

  it('refuses a transient NameID, which is no stable user id', async () => {
    // Arrange
    const app = await samlApp()
    await app.setUp()

    // Act
    const result = await app.signIn({
      nameId: '_tmp123',
      nameIdFormat: 'urn:oasis:names:tc:SAML:2.0:nameid-format:transient',
    })

    // Assert
    expect(result.location).toContain('error=saml_no_subject')
  })

  it('refuses a new user when sign-up is off and still signs in an existing one', async () => {
    // Arrange
    const app = await samlApp({ disableSignUp: true })
    await app.setUp()
    const store = (await app.context()).store
    await store.update('user', [{ field: 'email', value: 'owner@acme.com' }], {
      emailVerified: true,
    })

    // Act
    const stranger = await app.signIn({ email: 'new@acme.com' })
    const owner = await app.signIn({ email: 'owner@acme.com' })

    // Assert
    expect(stranger.location).toContain('error=')
    expect(await app.sessionOf(stranger.browser)).toBeNull()
    expect((await app.sessionOf(owner.browser))?.user.email).toBe('owner@acme.com')
  })

  it('takes an unverified account back from whoever signed up with the address', async () => {
    // Arrange
    const app = await samlApp()
    await app.setUp()
    const password = { email: 'owner@acme.com', password: 'correct horse battery' }

    // Act
    const result = await app.signIn({ email: 'owner@acme.com' })
    const old = await new Browser(app.auth).json('/sign-in/email', password)

    // Assert
    expect((await app.sessionOf(result.browser))?.user.email).toBe('owner@acme.com')
    expect(old.status).toBe(401)
  })

  it('accepts only one use of a ticket', async () => {
    // Arrange
    const app = await samlApp()
    await app.setUp({ allowIdpInitiated: true })
    const response = app.idp.response({ acs: app.acs, audience: app.audience })
    const first = await app.post(new Browser(app.auth), response)
    const thief = new Browser(app.auth)

    // Act
    const reused = await thief.call(first.next)

    // Assert
    expect(first.location).toBe('/')
    expect(reused.headers.get('location')).toContain('error=saml_invalid_response')
    expect(await app.sessionOf(thief)).toBeNull()
  })

  it('refuses sign-in through a disabled connection', async () => {
    // Arrange
    const app = await samlApp()
    const { connection } = await app.setUp()
    const begun = await app.start()
    await app.auth.api.updateSamlConnection({ body: { id: connection.id, enabled: false } })
    const response = app.idp.response({
      acs: app.acs,
      audience: app.audience,
      inResponseTo: begun.requestId,
    })

    // Act
    const landed = await app.post(begun.browser, response, begun.relay)

    // Assert
    expect(landed.location).toContain('error=saml_not_found')
  })

  it('accepts the next certificate during a rotation, then only it', async () => {
    // Arrange
    const app = await samlApp()
    const { connection } = await app.setUp()
    const next = await keyPair('idp-next.test')
    await app.auth.api.updateSamlConnection({
      body: { id: connection.id, idpCertificates: [app.idp.key.cert, next.cert] },
    })

    // Act
    const during = await app.signIn({ key: next })
    await app.auth.api.updateSamlConnection({
      body: { id: connection.id, idpCertificates: [next.cert] },
    })
    const oldKey = await app.signIn()

    // Assert
    expect(during.location).toBe('/')
    expect(oldKey.location).toContain('error=saml_invalid_response')
  })

  it('sends errors to the error callback the sign-in named', async () => {
    // Arrange
    const app = await samlApp()
    await app.setUp()

    // Act
    const result = await app.signIn(
      { email: 'mallory@other.test' },
      { email: 'ada@acme.com', errorCallbackURL: '/sign-in?sso=failed' },
    )

    // Assert
    expect(result.location).toBe('/sign-in?sso=failed&error=saml_email_not_allowed')
  })
})
