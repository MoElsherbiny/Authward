import { describe, expect, it } from 'vitest'
import { setupPortalAuth } from '../fixtures/setup-portal'

describe('setup portal', () => {
  it('shows the IT team what to set up, with no caching and no secrets', async () => {
    // Arrange
    const { setUp, portal } = setupPortalAuth()
    const { token, organizationId } = await setUp()

    // Act
    const state = await portal(token, '')

    // Assert
    expect(state.status).toBe(200)
    expect(state.headers.get('cache-control')).toBe('no-store')
    expect(state.headers.get('referrer-policy')).toBe('no-referrer')
    expect(state.data).toMatchObject({
      organization: { id: organizationId, name: 'Acme' },
      redirectURIBase: 'http://app.test/api/auth/sso/callback/',
      scimBaseURL: 'http://app.test/api/auth/scim/v2',
      domains: [],
      connections: [],
      pendingScimTokens: 0,
    })
    expect(JSON.stringify(state.data)).not.toContain(token)
  })

  it('lets IT verify the domain and connect, but sign-in waits for approval', async () => {
    // Arrange
    const { setUp, portal, portalDomain, connectionBody, signInAs, events } = setupPortalAuth()
    const { owner, organizationId, token, linkId } = await setUp()
    const user = { sub: 'okta-1', email: 'ada@acme.com', email_verified: true, name: 'Ada' }

    // Act
    const verified = await portalDomain(token)
    const created = await portal(token, '/connections', connectionBody({ enabled: true }))
    const before = await signInAs(user).catch((error: Error) => error)
    const state = await portal(token, '')
    const tooSoon = await owner.browser.json<{ code: string }>('/sso-setup/links/approve', {
      body: { organizationId, id: linkId },
    })
    await portal(token, '/finish')
    const approved = await owner.browser.json('/sso-setup/links/approve', {
      body: { organizationId, id: linkId },
    })
    const after = await signInAs(user)

    // Assert
    expect(verified.status).toBe(200)
    expect(created.status).toBe(200)
    expect(created.data).toMatchObject({ enabled: false, organizationId })
    expect(before).toBeInstanceOf(Error)
    expect(state.data.connections).toMatchObject([{ providerId: 'acme', pendingApproval: true }])
    expect(tooSoon.data.code).toBe('SSO_SETUP_NOT_FINISHED')
    expect(approved.data).toEqual({ connections: 1, scimTokens: 0 })
    expect(after.location).not.toContain('error')
    const types = events.map((event) => event.type)
    expect(types).toEqual(
      expect.arrayContaining([
        'sso-setup.domain-claimed',
        'sso-setup.domain-verified',
        'sso-setup.connection-created',
        'sso-setup.approved',
      ]),
    )
  })

  it('makes SCIM tokens that only work once an admin approves', async () => {
    // Arrange
    const { setUp, portal, scimCall } = setupPortalAuth()
    const { owner, organizationId, token, linkId } = await setUp()

    // Act
    const made = await portal(token, '/scim-tokens', { name: 'Okta' })
    const scimToken = made.data.token as string
    const before = await scimCall(scimToken)
    const pending = await portal(token, '')
    await portal(token, '/finish')
    await owner.browser.json('/sso-setup/links/approve', { body: { organizationId, id: linkId } })
    const after = await scimCall(scimToken)

    // Assert
    expect(made.status).toBe(200)
    expect(before).toBe(401)
    expect(pending.data.pendingScimTokens).toBe(1)
    expect(after).toBe(200)
  })

  it('ignores an organizationId sent in the body and keeps to the link', async () => {
    // Arrange
    const { setUp, portal, organizationOf, connectionBody } = setupPortalAuth()
    const { organizationId, token } = await setUp()
    const rival = await organizationOf('Rival', 'boss@rival.com')

    // Act
    const claim = await portal(token, '/domains', {
      domain: 'acme.com',
      organizationId: rival.organizationId,
    })
    const created = await portal(
      token,
      '/connections',
      connectionBody({ organizationId: rival.organizationId }),
    )

    // Assert
    expect(claim.status).toBe(200)
    expect(claim.data.domain).toMatchObject({ organizationId })
    expect(created.data).toMatchObject({ organizationId })
  })

  it('edits only connections this link made, and only while they wait', async () => {
    // Arrange
    const { auth, setUp, portal, portalDomain, connectionBody, connect } = setupPortalAuth()
    const { organizationId, token } = await setUp()
    await portalDomain(token)
    const existing = await connect(organizationId, 'existing')
    const mine = await portal(token, '/connections', connectionBody())
    const id = mine.data.id as string

    // Act
    const rename = await portal(token, '/connections/update', { id, name: 'Renamed' })
    const sneak = await portal(token, '/connections/update', { id, enabled: true })
    const other = await portal(token, '/connections/update', { id: existing.id, name: 'Mine' })
    await (await auth.$context).store.update('ssoConnection', [{ field: 'id', value: id }], {
      enabled: true,
    })
    const late = await portal(token, '/connections/update', { id, name: 'Late' })

    // Assert
    expect(rename.data).toMatchObject({ name: 'Renamed', enabled: false })
    expect(sneak.data).toMatchObject({ enabled: false })
    expect(other.status).toBe(404)
    expect(late.status).toBe(404)
  })

  it('stops the link when IT finishes, leaving the work for approval', async () => {
    // Arrange
    const { setUp, portal, portalDomain, connectionBody } = setupPortalAuth()
    const { owner, organizationId, token, linkId } = await setUp()
    await portalDomain(token)
    await portal(token, '/connections', connectionBody())

    // Act
    const finished = await portal(token, '/finish')
    const after = await portal(token, '')
    const approved = await owner.browser.json('/sso-setup/links/approve', {
      body: { organizationId, id: linkId },
    })

    // Assert
    expect(finished.status).toBe(200)
    expect(after.status).toBe(401)
    expect(approved.data).toEqual({ connections: 1, scimTokens: 0 })
  })
})
