import { describe, expect, it } from 'vitest'
import { organization, ssoSetup } from '../../src/index'
import { pluginAuth } from '../fixtures/harness'
import { FakeIdp } from '../fixtures/idp'
import { setupPortalAuth } from '../fixtures/setup-portal'

describe('setup portal safety', () => {
  it('gives the same answer to every link that does not work', async () => {
    // Arrange
    const { auth, setUp, portal } = setupPortalAuth()
    await setUp()
    const none = await auth.handler(new Request('http://app.test/api/auth/sso-setup/portal'))

    // Act
    const answers = await Promise.all([
      portal('', ''),
      portal('agscim_abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG', ''),
      portal('agsetup_abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG', ''),
      portal(`agsetup_${'a'.repeat(200)}`, ''),
    ])

    // Assert
    expect(none.status).toBe(401)
    for (const answer of answers) {
      expect(answer.status).toBe(401)
      expect(answer.data).toMatchObject({ code: 'SSO_SETUP_UNAUTHORIZED' })
    }
  })

  it('stops a link once it expires or its admin is no longer an admin', async () => {
    // Arrange
    const { auth, setUp, portal, linkFor, member } = setupPortalAuth()
    const acme = await setUp()
    const admin = await member(acme.organizationId, 'it-lead@acme.com', 'admin')
    const second = await linkFor(admin.browser, acme.organizationId)
    const { store } = await auth.$context

    // Act
    await store.update('ssoSetupLink', [{ field: 'id', value: acme.linkId }], {
      expiresAt: new Date(Date.now() - 1000),
    })
    const expired = await portal(acme.token, '')
    const beforeDemotion = await portal(second.data.token, '')
    await store.update('member', [{ field: 'userId', value: admin.id }], { role: 'member' })
    const demoted = await portal(second.data.token, '')

    // Assert
    expect(expired.status).toBe(401)
    expect(beforeDemotion.status).toBe(200)
    expect(demoted.status).toBe(401)
  })

  it('refuses issuers the server should not fetch', async () => {
    // Arrange
    const { setUp, portal, portalDomain, connectionBody } = setupPortalAuth()
    const { token } = await setUp()
    await portalDomain(token)
    const issuers = [
      'http://idp.example',
      'https://127.0.0.1',
      'https://[::1]',
      'https://localhost',
      'https://metadata.google.internal',
      'https://idp.example:8443',
      'https://user:pass@idp.example',
      'not a url',
    ]

    // Act
    const answers = await Promise.all(
      issuers.map((issuer) => portal(token, '/connections', connectionBody({ issuer }))),
    )

    // Assert
    for (const answer of answers) {
      expect(answer.status).toBe(400)
      expect(answer.data).toMatchObject({ code: 'SSO_SETUP_ISSUER_NOT_ALLOWED' })
    }
  })

  it('keeps issuers to the allowed hosts when they are set', async () => {
    // Arrange
    const okta = new FakeIdp('acme-okta')
    const { setUp, portal, portalDomain, connectionBody, idp } = setupPortalAuth(
      { issuerHosts: ['acme-okta.example'] },
      [okta],
    )
    const { token } = await setUp()
    await portalDomain(token)

    // Act
    const outside = await portal(
      token,
      '/connections',
      connectionBody({ issuer: 'https://evil.com' }),
    )
    const inside = await portal(token, '/connections', connectionBody({ issuer: idp.issuer }))

    // Assert
    expect(outside.data).toMatchObject({ code: 'SSO_SETUP_ISSUER_NOT_ALLOWED' })
    expect(inside.status).toBe(200)
  })

  it('checks its options and needs the organization and sso plugins', async () => {
    // Arrange
    const bad = [
      { adminRoles: [] },
      { linkLifetime: 60 },
      { linkLifetime: 30 * 24 * 3600 },
      { portalURL: 'http://app.example/setup' },
      { portalURL: 'https://app.example/setup?x=1' },
      { issuerHosts: ['https://okta.com'] },
    ]

    // Act
    const { auth } = pluginAuth([organization(), ssoSetup()])

    // Assert
    for (const options of bad) expect(() => ssoSetup(options)).toThrow(/ssoSetup/)
    expect(() => ssoSetup({ portalURL: 'http://localhost:3000/setup' })).not.toThrow()
    await expect(auth.$context).rejects.toMatchObject({ code: 'INVALID_OPTIONS' })
  })

  it('never changes a connection that was turned on while the change was running', async () => {
    // Arrange: the approval lands while the server reads the new issuer.
    const other = new FakeIdp('swapped')
    const app = setupPortalAuth({}, [new FakeIdp('first'), other])
    const { token } = await app.setUp()
    await app.portalDomain(token)
    const { data } = await app.portal(token, '/connections', app.connectionBody())
    const { store } = await app.auth.$context
    const where = [{ field: 'id', value: data.id }]
    const handle = other.handle.bind(other)
    other.handle = async (url, init) => {
      if (url.startsWith(other.issuer))
        await store.update('ssoConnection', where, { enabled: true })
      return handle(url, init)
    }

    // Act
    const late = await app.portal(token, '/connections/update', {
      id: data.id,
      issuer: other.issuer,
    })

    // Assert
    expect(late.status).toBe(404)
    const row = await store.findOne<{ issuer: string }>('ssoConnection', where)
    expect(row?.issuer).toBe(app.idp.issuer)
  })
})
