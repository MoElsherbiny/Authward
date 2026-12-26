import { describe, expect, it } from 'vitest'
import { Browser } from '../fixtures/harness'
import { setupPortalAuth } from '../fixtures/setup-portal'

describe('setup links', () => {
  it('gives an admin a link with a URL, keeps only its hash and lists it', async () => {
    // Arrange
    const { auth, events, setUp } = setupPortalAuth({ portalURL: 'https://app.test/setup' })

    // Act
    const { owner, organizationId, token, url } = await setUp()
    const list = await owner.browser.json<Record<string, unknown>[]>(
      `/sso-setup/links?organizationId=${organizationId}`,
    )
    const rows = await (await auth.$context).store.findMany<Record<string, unknown>>(
      'ssoSetupLink',
      {},
    )

    // Assert
    expect(token).toMatch(/^agsetup_[A-Za-z0-9_-]{43}$/)
    expect(url).toBe(`https://app.test/setup#token=${token}`)
    expect(list.status).toBe(200)
    expect(list.data).toHaveLength(1)
    expect(JSON.stringify(list.data)).not.toContain(token)
    expect(JSON.stringify(rows)).not.toContain(token)
    expect(events.map((event) => event.type)).toContain('sso-setup.link-created')
  })

  it('refuses a plain member, an outsider, another organization and a signed-out caller', async () => {
    // Arrange
    const { auth, setUp, person, organizationOf, member } = setupPortalAuth()
    const { owner, organizationId } = await setUp()
    const plain = await member(organizationId, 'member@acme.com', 'member')
    const stranger = await person('mallory@evil.com')
    const other = await organizationOf('Other', 'boss@other.com')
    const body = { body: { organizationId } }

    // Act
    const asMember = await plain.browser.json('/sso-setup/links', body)
    const listAsMember = await plain.browser.json(
      `/sso-setup/links?organizationId=${organizationId}`,
    )
    const outsider = await stranger.browser.json('/sso-setup/links', body)
    const cross = await owner.browser.json('/sso-setup/links', {
      body: { organizationId: other.organizationId },
    })
    const anonymous = await new Browser(auth).json('/sso-setup/links', body)

    // Assert
    expect(asMember.status).toBe(403)
    expect(asMember.data).toMatchObject({ code: 'SSO_SETUP_FORBIDDEN' })
    expect(listAsMember.status).toBe(403)
    expect(outsider.status).toBe(404)
    expect(cross.status).toBe(404)
    expect(anonymous.status).toBe(401)
  })

  it('lets an admin make a link but only the owner approve it', async () => {
    // Arrange: a connection can sign in as the owner, so an admin must not switch one on.
    const { setUp, member, linkFor } = setupPortalAuth()
    const { owner, organizationId } = await setUp()
    const admin = await member(organizationId, 'admin@acme.com', 'admin')
    const made = await linkFor(admin.browser, organizationId)
    const body = { body: { organizationId, id: made.data.link.id } }

    // Act
    const asAdmin = await admin.browser.json('/sso-setup/links/approve', body)
    const asOwner = await owner.browser.json('/sso-setup/links/approve', body)

    // Assert
    expect(made.status).toBe(200)
    expect(asAdmin.data).toMatchObject({ code: 'SSO_SETUP_FORBIDDEN' })
    expect(asOwner.data).not.toMatchObject({ code: 'SSO_SETUP_FORBIDDEN' })
  })

  it('keeps to three live links per organization', async () => {
    // Arrange
    const { setUp, linkFor } = setupPortalAuth()
    const { owner, organizationId } = await setUp()
    await linkFor(owner.browser, organizationId)
    await linkFor(owner.browser, organizationId)

    // Act
    const fourth = await linkFor(owner.browser, organizationId)

    // Assert
    expect(fourth.status).toBe(400)
    expect(fourth.data).toMatchObject({ code: 'SSO_SETUP_LIMIT_REACHED' })
  })

  it('stops a revoked link at once', async () => {
    // Arrange
    const { setUp, portal } = setupPortalAuth()
    const { owner, organizationId, token, linkId } = await setUp()

    // Act
    const revoked = await owner.browser.json('/sso-setup/links/revoke', {
      body: { organizationId, id: linkId },
    })
    const after = await portal(token, '')

    // Assert
    expect(revoked.status).toBe(200)
    expect(after.status).toBe(401)
    expect(after.data).toMatchObject({ code: 'SSO_SETUP_UNAUTHORIZED' })
  })

  it("will not approve or revoke another organization's link", async () => {
    // Arrange
    const { setUp, organizationOf } = setupPortalAuth()
    const acme = await setUp()
    const rival = await organizationOf('Rival', 'boss@rival.com')

    // Act
    const approve = await rival.owner.browser.json('/sso-setup/links/approve', {
      body: { organizationId: rival.organizationId, id: acme.linkId },
    })
    const revoke = await rival.owner.browser.json('/sso-setup/links/revoke', {
      body: { organizationId: rival.organizationId, id: acme.linkId },
    })

    // Assert
    expect(approve.status).toBe(404)
    expect(revoke.status).toBe(404)
    expect(approve.data).toMatchObject({ code: 'SSO_SETUP_NOT_FOUND' })
  })
})
