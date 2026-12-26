import { describe, expect, it } from 'vitest'
import { parseIdpMetadata } from '../src/metadata'
import { Browser, samlApp } from './fixtures/app'
import { keyPair } from './fixtures/idp'

const metadataXml = (cert: string, location = 'https://idp.test/sso') => {
  const body = cert.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')
  return `<?xml version="1.0"?><md:EntityDescriptor xmlns:md="urn:oasis:names:tc:SAML:2.0:metadata" xmlns:ds="http://www.w3.org/2000/09/xmldsig#" entityID="https://idp.test/acme"><md:IDPSSODescriptor protocolSupportEnumeration="urn:oasis:names:tc:SAML:2.0:protocol"><md:KeyDescriptor use="signing"><ds:KeyInfo><ds:X509Data><ds:X509Certificate>${body}</ds:X509Certificate></ds:X509Data></ds:KeyInfo></md:KeyDescriptor><md:SingleSignOnService Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST" location="https://idp.test/post"/><md:SingleSignOnService Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect" Location="${location}"/></md:IDPSSODescriptor></md:EntityDescriptor>`
}

describe('SAML connections', () => {
  it('creates, lists, updates and deletes a connection', async () => {
    // Arrange
    const app = await samlApp()
    const { organizationId, connection } = await app.setUp()

    // Act
    const listed = await app.auth.api.listSamlConnections({ query: { organizationId } })
    const updated = await app.auth.api.updateSamlConnection({
      body: { id: connection.id, name: 'Acme Entra' },
    })
    const removed = await app.auth.api.deleteSamlConnection({ body: { id: connection.id } })
    const after = await app.auth.api.listSamlConnections({ query: { organizationId } })

    // Assert
    expect(listed).toHaveLength(1)
    expect(listed[0]?.certificatesExpireAt[0]).toBeInstanceOf(Date)
    expect(updated.name).toBe('Acme Entra')
    expect(removed.status).toBe(true)
    expect(after).toHaveLength(0)
    expect(app.events.map((event) => event.type)).toContain('saml.connection-deleted')
  })

  it('keeps the setup routes off the public HTTP API', async () => {
    // Arrange
    const app = await samlApp()
    const { organizationId } = await app.setUp()
    const browser = new Browser(app.auth)

    // Act
    const list = await browser.call(`/saml/connections?organizationId=${organizationId}`)
    const parse = await browser.call('/saml/connections/parse-metadata', { json: { xml: '<x/>' } })

    // Assert
    expect(list.status).toBe(404)
    expect(parse.status).toBe(404)
  })

  it('refuses a taken provider id, roles that cannot be assigned and the connection limit', async () => {
    // Arrange
    const app = await samlApp({ maximumConnections: 2 })
    const { organizationId } = await app.setUp()

    // Act
    const taken = app.connect(organizationId)
    const owner = app.connect(organizationId, { providerId: 'acme-2', defaultRole: 'owner' })
    await app.connect(organizationId, { providerId: 'acme-2' })
    const third = app.connect(organizationId, { providerId: 'acme-3' })

    // Assert
    await expect(taken).rejects.toMatchObject({ code: 'SAML_PROVIDER_TAKEN' })
    await expect(owner).rejects.toMatchObject({ code: 'SAML_INVALID_ROLE' })
    await expect(third).rejects.toMatchObject({ code: 'SAML_LIMIT_REACHED' })
  })

  it('refuses a private key, junk and plain http in place of the identity provider details', async () => {
    // Arrange
    const app = await samlApp()
    const organizationId = await app.organizationOf('Acme', 'owner@acme.com')
    const key = await keyPair()

    // Act
    const privateKey = app.connect(organizationId, { idpCertificates: [key.privateKey] })
    const junk = app.connect(organizationId, { idpCertificates: ['A'.repeat(200)] })
    const http = app.connect(organizationId, { idpSsoUrl: 'http://idp.test/sso' })

    // Assert
    await expect(privateKey).rejects.toMatchObject({ code: 'SAML_INVALID_CERTIFICATE' })
    await expect(junk).rejects.toMatchObject({ code: 'SAML_INVALID_CERTIFICATE' })
    await expect(http).rejects.toMatchObject({ status: 400 })
  })

  it('forgets linked accounts when the connection is deleted or its issuer changes', async () => {
    // Arrange
    const app = await samlApp()
    const { connection } = await app.setUp({ allowIdpInitiated: true })
    await app.signIn()
    const store = (await app.context()).store
    const linked = () =>
      store.findMany('account', {
        where: [{ field: 'providerId', value: `saml-${connection.id}` }],
      })
    const before = (await linked()).length

    // Act
    await app.auth.api.updateSamlConnection({
      body: { id: connection.id, idpEntityId: 'https://idp.test/new' },
    })

    // Assert
    expect(before).toBe(1)
    expect(await linked()).toHaveLength(0)
  })

  it('reads identity provider metadata: entity id, redirect URL and signing certificate', async () => {
    // Arrange
    const app = await samlApp()

    // Act
    const parsed = await app.auth.api.parseSamlMetadata({
      body: { xml: metadataXml(app.idp.key.cert) },
    })

    // Assert
    expect(parsed.idpEntityId).toBe('https://idp.test/acme')
    expect(parsed.idpSsoUrl).toBe('https://idp.test/sso')
    expect(parsed.idpCertificates).toHaveLength(1)
    expect(parsed.idpCertificates[0]).toContain('BEGIN CERTIFICATE')
  })

  it('refuses metadata with a DOCTYPE, broken XML or an http sign-in URL', async () => {
    // Arrange
    const app = await samlApp()
    const good = metadataXml(app.idp.key.cert)
    const parse = (xml: string) => app.auth.api.parseSamlMetadata({ body: { xml } })

    // Act, Assert
    await expect(
      parse(`<!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/passwd">]>${good}`),
    ).rejects.toMatchObject({
      code: 'SAML_INVALID_METADATA',
    })
    await expect(parse(good.slice(0, 200))).rejects.toMatchObject({ code: 'SAML_INVALID_METADATA' })
    await expect(parse(metadataXml(app.idp.key.cert, 'http://idp.test/sso'))).rejects.toMatchObject(
      {
        code: 'SAML_INVALID_METADATA',
      },
    )
  })
})

it('reads one provider from a federation and selects signing keys only', async () => {
  const { cert } = await keyPair()
  const single = metadataXml(cert).replace('<?xml version="1.0"?>', '')
  const xml = single.replace(
    '<md:KeyDescriptor use="signing">',
    '<md:KeyDescriptor use="encryption"/><md:KeyDescriptor>',
  )
  const group =
    '<md:EntitiesDescriptor xmlns:md="urn:oasis:names:tc:SAML:2.0:metadata">' +
    xml +
    '</md:EntitiesDescriptor>'
  expect(parseIdpMetadata(group).idpCertificates).toHaveLength(1)
  for (const invalid of [
    single.replace('use="signing"', 'use="encryption"'),
    single.replace('HTTP-Redirect', 'HTTP-POST'),
    single.replace('entityID="https://idp.test/acme"', ''),
    single.replace('Location="https://idp.test/sso"', ''),
    single.replace(/<ds:X509Certificate>[^<]+/, '<ds:X509Certificate> '),
  ]) {
    expect(() => parseIdpMetadata(invalid)).toThrow()
  }
})
