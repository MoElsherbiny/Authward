import { describe, expect, it } from 'vitest'
import { verifiedSsoDomain } from '../src/index'
import { FakeIdp } from './fixtures/idp'
import { setupPortalAuth } from './fixtures/setup-portal'

const eq = (field: string, value: unknown) => [{ field, value }]

describe('sso-setup security: discovery TOCTOU and approval integrity', () => {
  it('refuses a slow connection update whose discovery finishes after /finish', async () => {
    // Arrange
    const evil = new FakeIdp('evil-update')
    const app = setupPortalAuth({}, [new FakeIdp('good-first'), evil])
    const { owner, organizationId, token, linkId } = await app.setUp()
    await app.portalDomain(token)
    const created = await app.portal(token, '/connections', app.connectionBody())
    const connectionId = String(created.data.id)
    const handle = evil.handle.bind(evil)
    evil.handle = async (url, init) => {
      if (url.startsWith(evil.issuer)) await app.portal(token, '/finish')
      return handle(url, init)
    }

    // Act
    const late = await app.portal(token, '/connections/update', {
      id: connectionId,
      issuer: evil.issuer,
    })
    const approved = await owner.browser.json('/sso-setup/links/approve', {
      body: { organizationId, id: linkId },
    })
    const { store } = await app.auth.$context
    const row = await store.findOne<{ issuer: string; enabled: boolean }>(
      'ssoConnection',
      eq('id', connectionId),
    )

    // Assert
    expect(late.status).toBe(401)
    expect(late.data).toMatchObject({ code: 'SSO_SETUP_UNAUTHORIZED' })
    expect(approved.status).toBe(200)
    expect(row).toMatchObject({ issuer: app.idp.issuer, enabled: true })
  })

  it('refuses a slow connection creation whose discovery finishes after /finish', async () => {
    // Arrange
    const evil = new FakeIdp('evil-create')
    const app = setupPortalAuth({}, [new FakeIdp('good-only'), evil])
    const { organizationId, token } = await app.setUp()
    await app.portalDomain(token)
    const handle = evil.handle.bind(evil)
    evil.handle = async (url, init) => {
      if (url.startsWith(evil.issuer)) await app.portal(token, '/finish')
      return handle(url, init)
    }

    // Act
    const late = await app.portal(
      token,
      '/connections',
      app.connectionBody({ providerId: 'evil-sso', issuer: evil.issuer }),
    )
    const { store } = await app.auth.$context
    const rows = await store.findMany('ssoConnection', {
      where: eq('organizationId', organizationId),
    })

    // Assert
    expect(late.status).toBe(401)
    expect(late.data).toMatchObject({ code: 'SSO_SETUP_UNAUTHORIZED' })
    expect(rows).toHaveLength(0)
  })

  it('rejects approval when a connection changed after /finish or reviewHash mismatches', async () => {
    // Arrange
    const app = setupPortalAuth()
    const { owner, organizationId, token, linkId } = await app.setUp()
    await app.portalDomain(token)
    const created = await app.portal(token, '/connections', app.connectionBody())
    const connectionId = String(created.data.id)
    await app.portal(token, '/finish')
    const listed = await owner.browser.json<{ id: string; reviewHash?: string }[]>(
      `/sso-setup/links?organizationId=${organizationId}`,
    )
    const wrongHash = await owner.browser.json<{ code: string }>('/sso-setup/links/approve', {
      body: { organizationId, id: linkId, reviewHash: 'wrong-hash' },
    })

    // Act: tamper with connection row after /finish
    const { store } = await app.auth.$context
    await store.update('ssoConnection', eq('id', connectionId), {
      issuer: 'https://tampered.example',
    })
    const afterTamper = await owner.browser.json<{ code: string }>('/sso-setup/links/approve', {
      body: { organizationId, id: linkId },
    })
    const row = await store.findOne<{ enabled: boolean }>('ssoConnection', eq('id', connectionId))

    // Assert
    expect(listed.data[0]?.reviewHash).toBeTruthy()
    expect(wrongHash.status).toBe(409)
    expect(wrongHash.data.code).toBe('SSO_SETUP_CHANGED')
    expect(afterTamper.status).toBe(409)
    expect(afterTamper.data.code).toBe('SSO_SETUP_CHANGED')
    expect(row?.enabled).toBe(false)
  })
})

describe('sso-setup security: pending domains until admin approval', () => {
  it('stages portal-verified domains as pending and activates only on approval', async () => {
    // Arrange
    const app = setupPortalAuth()
    const { auth, connect, signInAs, portalDomain, portal } = app
    const { owner, organizationId, token, linkId } = await app.setUp()
    await connect(organizationId, 'live-sso')
    const scimApi = auth.api as unknown as {
      createScimToken: (input: {
        body: { organizationId: string; name: string }
      }) => Promise<{ token: string }>
    }
    const scimTok = await scimApi.createScimToken({
      body: { organizationId, name: 'Existing SCIM' },
    })

    // Act: IT verifies domain via portal BEFORE admin approval
    const verified = await portalDomain(token, 'acme.com')
    const context = await auth.$context
    const ownerBefore = await verifiedSsoDomain(context, 'acme.com')
    const ssoBefore = await signInAs(
      { sub: 'u1', email: 'ada@acme.com', email_verified: true },
      { providerId: 'live-sso', errorCallbackURL: '/oops' },
    )
    const scimBefore = await auth.handler(
      new Request('http://app.test/api/auth/scim/v2/Users', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${scimTok.token}`,
          'content-type': 'application/scim+json',
        },
        body: JSON.stringify({
          schemas: ['urn:ietf:params:scim:schemas:core:2.0:User'],
          userName: 'ada@acme.com',
          emails: [{ value: 'ada@acme.com', primary: true }],
        }),
      }),
    )

    // Act: IT finishes and owner approves with reviewHash
    await portal(token, '/finish')
    const listed = await owner.browser.json<{ id: string; reviewHash: string }[]>(
      `/sso-setup/links?organizationId=${organizationId}`,
    )
    const approved = await owner.browser.json('/sso-setup/links/approve', {
      body: { organizationId, id: linkId, reviewHash: listed.data[0]?.reviewHash },
    })
    const ownerAfter = await verifiedSsoDomain(context, 'acme.com')
    const ssoAfter = await signInAs(
      { sub: 'u1', email: 'ada@acme.com', email_verified: true },
      { providerId: 'live-sso' },
    )

    // Assert
    expect(verified.status).toBe(200)
    expect(ownerBefore).toBeNull()
    expect(ssoBefore.location).toBe('/oops?error=sso_email_not_allowed')
    expect(scimBefore.status).toBe(400)
    expect(approved.status).toBe(200)
    expect(ownerAfter?.organizationId).toBe(organizationId)
    expect(ssoAfter.location).not.toContain('error')
  })
})
