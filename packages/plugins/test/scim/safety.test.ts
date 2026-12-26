import { describe, expect, it } from 'vitest'
import { organization, scim } from '../../src/index'
import { pluginAuth } from '../fixtures/harness'
import { scimAuth } from '../fixtures/scim'

describe('scim safety', () => {
  it('answers every bad token the same way, and never without one', async () => {
    // Arrange
    const { auth, call, setUp, api } = scimAuth()
    const { token, organizationId, tokenId } = await setUp()
    const store = (await auth.$context).store
    const spare = await api.createScimToken({ body: { organizationId, name: 'Old' } })
    await store.update('scimToken', [{ field: 'id', value: spare.scimToken.id }], {
      expiresAt: new Date(Date.now() - 1000),
    })

    // Act
    const answers = await Promise.all([
      call('', '/Users'),
      call('scim_not-a-real-token', '/Users'),
      call(token.replace('scim_', 'oops_'), '/Users'),
      call(`${token}${'x'.repeat(200)}`, '/Users'),
      call(spare.token, '/Users'),
      call('', '/ServiceProviderConfig'),
    ])
    await api.deleteScimToken({ body: { organizationId, id: tokenId } })
    const deleted = await call(token, '/Users')

    // Assert
    for (const answer of [...answers, deleted]) {
      expect(answer.status).toBe(401)
      expect(answer.data).toMatchObject({
        detail: 'A valid SCIM bearer token is required.',
        status: '401',
      })
    }
  })

  it("never shows or changes another organization's users", async () => {
    // Arrange
    const { call, setUp, oktaUser, organizationOf, verifyDomain, tokenFor } = scimAuth()
    const { token } = await setUp()
    const ada = await call(token, '/Users', 'POST', oktaUser('ada.lovelace@acme.com'))
    const rival = await organizationOf('Rival', 'boss@rival.com')
    await verifyDomain(rival.organizationId, 'rival.com')
    const rivalToken = (await tokenFor(rival.organizationId)).token
    const id = String(ada.data.id)

    // Act
    const read = await call(rivalToken, `/Users/${id}`)
    const put = await call(rivalToken, `/Users/${id}`, 'PUT', oktaUser('ada.lovelace@acme.com'))
    const removed = await call(rivalToken, `/Users/${id}`, 'DELETE')
    const listed = await call(rivalToken, '/Users')
    const claimed = await call(rivalToken, '/Users', 'POST', oktaUser('ada.lovelace@acme.com'))

    // Assert
    expect([read.status, put.status, removed.status]).toEqual([404, 404, 404])
    expect(listed.data.totalResults).toBe(0)
    expect(claimed.status).toBe(400)
    expect((await call(token, `/Users/${id}`)).status).toBe(200)
  })

  it('only takes emails on domains the organization verified', async () => {
    // Arrange
    const { call, setUp, oktaUser } = scimAuth()
    const unverified = await setUp({ domain: false })

    // Act
    const answer = await call(unverified.token, '/Users', 'POST', oktaUser('ada@acme.com'))
    const elsewhere = await call(unverified.token, '/Users', 'POST', oktaUser('ada@gmail.com'))

    // Assert
    expect(answer.status).toBe(400)
    expect(answer.data.scimType).toBe('invalidValue')
    expect(elsewhere.status).toBe(400)
  })

  it('never takes over an account whose email was not verified, and refuses duplicates', async () => {
    // Arrange
    const { call, setUp, oktaUser, person } = scimAuth()
    const { token } = await setUp()
    await person('mallory@acme.com', { verified: false })
    await call(token, '/Users', 'POST', oktaUser('ada.lovelace@acme.com'))

    // Act
    const unverified = await call(token, '/Users', 'POST', oktaUser('mallory@acme.com'))
    const twice = await call(token, '/Users', 'POST', oktaUser('ada.lovelace@acme.com'))

    // Assert
    expect(unverified.status).toBe(409)
    expect(twice.status).toBe(409)
    expect(twice.data.scimType).toBe('uniqueness')
  })

  it("keeps the owner's membership when the directory deletes them", async () => {
    // Arrange
    const { call, setUp, oktaUser, members } = scimAuth()
    const { token, organizationId, owner } = await setUp()
    await call(token, '/Users', 'POST', oktaUser('owner@acme.com'))

    // Act
    const removed = await call(token, `/Users/${owner.id}`, 'DELETE')

    // Assert
    expect(removed.status).toBe(204)
    const role = (await members(organizationId)).find((m) => m.userId === owner.id)?.role
    expect(role).toBe('owner')
  })

  it('does not change an email unless allowed, and keeps to the member limit', async () => {
    // Arrange
    const { call, setUp, oktaUser } = scimAuth({ membershipLimit: 2 })
    const { token } = await setUp()
    const ada = await call(token, '/Users', 'POST', oktaUser('ada.lovelace@acme.com'))

    // Act
    const moved = await call(
      token,
      `/Users/${String(ada.data.id)}`,
      'PUT',
      oktaUser('ada.lovelace@acme.com', { emails: [{ value: 'ada@acme.com', primary: true }] }),
    )
    const full = await call(token, '/Users', 'POST', oktaUser('grace.hopper@acme.com'))

    // Assert
    expect((moved.data.emails as { value: string }[])[0]?.value).toBe('ada.lovelace@acme.com')
    expect(full.status).toBe(403)
  })

  it('refuses a broken body or patch with a SCIM error', async () => {
    // Arrange
    const { call, setUp, oktaUser } = scimAuth()
    const { token } = await setUp()
    const ada = await call(token, '/Users', 'POST', oktaUser('ada.lovelace@acme.com'))

    // Act
    const noName = await call(token, '/Users', 'POST', { schemas: [] })
    const badPatch = await call(token, `/Users/${String(ada.data.id)}`, 'PATCH', { op: 'x' })
    const badOp = await call(token, `/Users/${String(ada.data.id)}`, 'PATCH', {
      schemas: ['urn:ietf:params:scim:api:messages:2.0:PatchOp'],
      Operations: [{ op: 'move', path: 'active' }],
    })

    // Assert
    expect([noName.status, badPatch.status, badOp.status]).toEqual([400, 400, 400])
  })
})

describe('scim setup', () => {
  it('shows tokens without their secret and keeps to the token limit', async () => {
    // Arrange
    const { api, setUp } = scimAuth({ maximumTokens: 2 })
    const { organizationId, token } = await setUp()
    await api.createScimToken({ body: { organizationId, name: 'Entra' } })

    // Act
    const listed = await api.listScimTokens({ query: { organizationId } })
    const third = api.createScimToken({ body: { organizationId, name: 'Third' } })

    // Assert
    expect(listed).toHaveLength(2)
    expect(JSON.stringify(listed)).not.toContain(token)
    expect(JSON.stringify(listed)).not.toContain('tokenHash')
    await expect(third).rejects.toMatchObject({ code: 'SCIM_LIMIT_REACHED' })
  })

  it("will not delete another organization's token or make one for a missing organization", async () => {
    // Arrange
    const { api, setUp, organizationOf } = scimAuth()
    const { tokenId } = await setUp()
    const rival = await organizationOf('Rival', 'boss@rival.com')

    // Act
    const steal = api.deleteScimToken({
      body: { organizationId: rival.organizationId, id: tokenId },
    })
    const missing = api.createScimToken({ body: { organizationId: 'nope', name: 'x' } })

    // Assert
    await expect(steal).rejects.toMatchObject({ code: 'SCIM_TOKEN_NOT_FOUND' })
    await expect(missing).rejects.toMatchObject({ code: 'SCIM_ORGANIZATION_NOT_FOUND' })
  })

  it('describes itself to the identity provider', async () => {
    // Arrange
    const { call, setUp } = scimAuth()
    const { token } = await setUp()

    // Act
    const config = await call(token, '/ServiceProviderConfig')
    const types = await call(token, '/ResourceTypes')
    const schemas = await call(token, '/Schemas')

    // Assert
    expect(config.data).toMatchObject({
      documentationUri: 'https://authward.buildwithsherbo.com/docs/plugins/scim',
      patch: { supported: true },
      bulk: { supported: false },
    })
    expect(types.data.totalResults).toBe(2)
    expect(schemas.data.totalResults).toBe(2)
  })

  it('needs the sso plugin and sane options', async () => {
    // Arrange
    const { auth } = pluginAuth([organization(), scim()])

    // Act + Assert
    await expect(auth.$context).rejects.toThrow(/organization and sso/)
    await expect(scimAuth({ defaultRole: 'owner' }).auth.$context).rejects.toThrow(/scim:/)
    expect(() => scim({ maximumTokens: 0 })).toThrow(/scim:/)
  })
})
