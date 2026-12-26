import { describe, expect, it } from 'vitest'
import { Browser, samlApp } from './fixtures/app'

describe('SAML sign-in', () => {
  it('signs a user in from a signed assertion and maps their group to a role', async () => {
    // Arrange
    const app = await samlApp()
    const { organizationId } = await app.setUp()

    // Act
    const result = await app.signIn({ groups: ['admins'] })

    // Assert
    expect(result.acsAnswer.status).toBe(303)
    expect(result.location).toBe('/')
    const session = await app.sessionOf(result.browser)
    expect(session?.user.email).toBe('ada@acme.com')
    const members = await (await app.context()).store.findMany<{ role: string; userId: string }>(
      'member',
      { where: [{ field: 'organizationId', value: organizationId }] },
    )
    expect(members.find((member) => member.userId === session?.user.id)?.role).toBe('admin')
    expect(app.events.some((event) => event.type === 'saml.sign-in')).toBe(true)
  })

  it('answers the identity provider URL with a signed-off request and a state cookie', async () => {
    // Arrange
    const app = await samlApp()
    await app.setUp()

    // Act
    const begun = await app.start()

    // Assert
    expect(begun.status).toBe(200)
    expect(begun.url.startsWith(app.idp.ssoUrl)).toBe(true)
    expect(begun.requestId).toMatch(/^_[0-9a-f]{40}$/)
    expect(begun.relay).toMatch(/^[0-9a-f]{64}$/)
    expect(begun.browser.has('saml_state')).toBe(true)
  })

  it('sends new users to the new-user callback and keeps the callback on later sign-ins', async () => {
    // Arrange
    const app = await samlApp()
    await app.setUp()
    const body = { email: 'ada@acme.com', callbackURL: '/home', newUserCallbackURL: '/welcome' }

    // Act
    const first = await app.signIn({}, body)
    const second = await app.signIn({}, body)

    // Assert
    expect(first.location).toBe('/welcome')
    expect(second.location).toBe('/home')
  })

  it('refuses a callback URL on another site', async () => {
    // Arrange
    const app = await samlApp()
    await app.setUp()

    // Act
    const begun = await app.start(undefined, {
      email: 'ada@acme.com',
      callbackURL: 'https://evil.test/',
    })

    // Assert
    expect(begun.status).toBe(400)
  })

  it('finds the connection by organization slug or provider id', async () => {
    // Arrange
    const app = await samlApp()
    await app.setUp()

    // Act
    const bySlug = await app.start(undefined, { organizationSlug: 'acme' })
    const byProvider = await app.start(undefined, { providerId: 'acme' })
    const unknown = await app.start(undefined, { email: 'ada@other.test' })

    // Assert
    expect(bySlug.status).toBe(200)
    expect(byProvider.status).toBe(200)
    expect(unknown.status).toBe(404)
  })

  it('serves service provider metadata with the ACS URL and signed assertions required', async () => {
    // Arrange
    const app = await samlApp()
    await app.setUp()

    // Act
    const response = await new Browser(app.auth).call('/saml/metadata/acme')
    const xml = await response.text()

    // Assert
    expect(response.headers.get('content-type')).toContain('application/samlmetadata+xml')
    expect(xml).toContain(`entityID="${app.audience}"`)
    expect(xml).toContain(`Location="${app.acs}"`)
    expect(xml).toContain('WantAssertionsSigned="true"')
  })
})
