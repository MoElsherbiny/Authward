import { describe, expect, it } from 'vitest'
import { organization, sso } from '../src/index'
import { Browser, pluginAuth } from './fixtures/harness'
import { FakeIdp } from './fixtures/idp'
import { ssoAuth } from './fixtures/sso'

describe('sso domains', () => {
  it('verifies a domain only once its TXT record is published', async () => {
    // Arrange
    const { auth, events, txt, organizationOf } = ssoAuth()
    const { organizationId } = await organizationOf('Acme', 'owner@acme.com')

    // Act
    const claim = await auth.api.createSsoDomain({ body: { organizationId, domain: 'Acme.com' } })
    const early = auth.api.verifySsoDomain({ body: { organizationId, domain: 'acme.com' } })
    await expect(early).rejects.toMatchObject({ code: 'SSO_DOMAIN_NOT_VERIFIED' })
    txt.set(claim.record.name, ['v=spf1 -all', claim.record.value])
    const verified = await auth.api.verifySsoDomain({
      body: { organizationId, domain: 'acme.com' },
    })

    // Assert
    expect(claim.domain.domain).toBe('acme.com')
    expect(claim.record.name).toBe('_authward-verification.acme.com')
    expect(claim.record.value).toMatch(/^authward-verification=[A-Za-z0-9_-]{32}$/)
    expect(verified.verifiedAt).toBeInstanceOf(Date)
    expect(events.map((event) => event.type)).toContain('sso.domain-verified')
  })

  it('refuses a domain another organization still proves, whoever claimed it first', async () => {
    // Arrange
    const { auth, txt, organizationOf, verifyDomain } = ssoAuth()
    const acme = await organizationOf('Acme', 'owner@acme.com')
    const rival = await organizationOf('Rival', 'boss@rival.com')
    const body = { organizationId: rival.organizationId, domain: 'acme.com' }
    const claim = await auth.api.createSsoDomain({ body })
    await verifyDomain(acme.organizationId, 'acme.com')
    const [acmeRecord = ''] = txt.get(claim.record.name) ?? []

    // Act
    const unproven = auth.api.verifySsoDomain({ body })
    await expect(unproven).rejects.toMatchObject({ code: 'SSO_DOMAIN_NOT_VERIFIED' })
    txt.set(claim.record.name, [acmeRecord, claim.record.value])
    const both = auth.api.verifySsoDomain({ body })

    // Assert
    await expect(both).rejects.toMatchObject({ code: 'SSO_DOMAIN_TAKEN' })
  })

  it('keeps to the domain limit and refuses an organization that does not exist', async () => {
    // Arrange
    const { auth, organizationOf } = ssoAuth({ maximumDomains: 1 })
    const { organizationId } = await organizationOf('Acme', 'owner@acme.com')
    await auth.api.createSsoDomain({ body: { organizationId, domain: 'acme.com' } })

    // Act
    const second = auth.api.createSsoDomain({ body: { organizationId, domain: 'acme.io' } })
    const ghost = auth.api.createSsoDomain({ body: { organizationId: 'nope', domain: 'x.com' } })
    const bad = auth.api.createSsoDomain({ body: { organizationId, domain: 'not a domain' } })

    // Assert
    await expect(second).rejects.toMatchObject({ code: 'SSO_LIMIT_REACHED' })
    await expect(ghost).rejects.toMatchObject({ code: 'SSO_NOT_FOUND' })
    await expect(bad).rejects.toMatchObject({ code: 'VALIDATION_ERROR' })
  })

  it('serves no setup route over HTTP', async () => {
    // Arrange
    const { auth, person } = ssoAuth()
    const { browser } = await person('owner@acme.com')

    // Act
    const answers = await Promise.all([
      browser.call('/sso/domains', { body: { organizationId: 'o', domain: 'acme.com' } }),
      browser.call('/sso/connections?organizationId=o'),
      browser.call('/sso/connections/delete', { body: { id: 'c' } }),
      new Browser(auth).call('/sso/domains/verify', {
        body: { organizationId: 'o', domain: 'a.com' },
      }),
    ])

    // Assert
    expect(answers.map((answer) => answer.status)).toEqual([404, 404, 404, 404])
  })

  it('lists and removes domains', async () => {
    // Arrange
    const { auth, events, organizationOf, verifyDomain } = ssoAuth()
    const { organizationId } = await organizationOf('Acme', 'owner@acme.com')
    await verifyDomain(organizationId, 'acme.com')

    // Act
    const listed = await auth.api.listSsoDomains({ query: { organizationId } })
    const removed = await auth.api.deleteSsoDomain({ body: { organizationId, domain: 'acme.com' } })
    const twice = await auth.api.deleteSsoDomain({ body: { organizationId, domain: 'acme.com' } })

    // Assert
    expect(listed.map((claim) => claim.domain.domain)).toEqual(['acme.com'])
    expect([removed.status, twice.status]).toEqual([true, false])
    expect(events.filter((event) => event.type === 'sso.domain-removed')).toHaveLength(1)
  })
})

describe('sso connections', () => {
  it('seals the client secret and never returns it', async () => {
    // Arrange
    const { auth, setUp } = ssoAuth()

    // Act
    const { organizationId, connection } = await setUp()
    const listed = await auth.api.listSsoConnections({ query: { organizationId } })
    const row = await (await auth.$context).store.findOne<{ clientSecret: string }>(
      'ssoConnection',
      [{ field: 'id', value: connection.id }],
    )

    // Assert
    expect(connection).not.toHaveProperty('clientSecret')
    expect(listed[0]).not.toHaveProperty('clientSecret')
    expect(JSON.stringify(listed)).not.toContain('idp-client-secret')
    expect(row?.clientSecret).toBeTruthy()
    expect(row?.clientSecret).not.toContain('idp-client-secret')
    expect(listed[0]?.roleMapping).toEqual([{ group: 'admins', role: 'admin' }])
  })

  it('refuses a bad issuer, a role it may not give and a taken provider id', async () => {
    // Arrange
    const noKeys = new FakeIdp('nokeys', 'acme-app', false)
    const { connect, setUp, organizationOf, verifyDomain } = ssoAuth({}, [new FakeIdp(), noKeys])
    const { organizationId } = await setUp()
    const other = await organizationOf('Other', 'boss@other.com')
    await verifyDomain(other.organizationId, 'other.com')

    // Act
    const keyless = connect(organizationId, 'keyless', noKeys)
    const owner = connect(organizationId, 'owners', undefined, { roleMapping: { all: 'owner' } })
    const fallback = connect(organizationId, 'fallback', undefined, { defaultRole: 'owner' })
    const taken = connect(other.organizationId, 'acme')
    const insecure = connect(organizationId, 'plain', {
      issuer: 'http://idp.example',
      clientId: 'x',
    } as FakeIdp)

    // Assert
    await expect(keyless).rejects.toMatchObject({ code: 'SSO_ISSUER_INVALID' })
    await expect(owner).rejects.toMatchObject({ code: 'SSO_INVALID_ROLE' })
    await expect(fallback).rejects.toMatchObject({ code: 'SSO_INVALID_ROLE' })
    await expect(taken).rejects.toMatchObject({ code: 'SSO_PROVIDER_TAKEN' })
    await expect(insecure).rejects.toMatchObject({ code: 'VALIDATION_ERROR' })
  })

  it('keeps to the connection limit', async () => {
    // Arrange
    const { connect, setUp } = ssoAuth({ maximumConnections: 1 })
    const { organizationId } = await setUp()

    // Act
    const second = connect(organizationId, 'second')

    // Assert
    await expect(second).rejects.toMatchObject({ code: 'SSO_LIMIT_REACHED' })
  })

  it('updates a connection, keeping or replacing the secret', async () => {
    // Arrange
    const { auth, setUp } = ssoAuth()
    const { connection } = await setUp()
    const store = (await auth.$context).store
    const secret = async () =>
      (
        await store.findOne<{ clientSecret: string | null }>('ssoConnection', [
          { field: 'id', value: connection.id },
        ])
      )?.clientSecret

    // Act
    const before = await secret()
    const renamed = await auth.api.updateSsoConnection({
      body: { id: connection.id, name: 'Okta' },
    })
    const kept = await secret()
    await auth.api.updateSsoConnection({ body: { id: connection.id, clientSecret: null } })
    const missing = auth.api.updateSsoConnection({ body: { id: 'nope', name: 'x' } })

    // Assert
    expect(renamed.name).toBe('Okta')
    expect(kept).toBe(before)
    expect(await secret()).toBeNull()
    await expect(missing).rejects.toMatchObject({ code: 'SSO_NOT_FOUND' })
  })

  it('checks its options and needs the organization plugin', async () => {
    // Arrange
    const lonely = pluginAuth([sso()]).auth

    // Act
    const start = lonely.$context

    // Assert
    expect(() => sso({ defaultRole: 'owner' })).toThrow(/defaultRole/)
    expect(() => sso({ maximumConnections: 0 })).toThrow(/maximumConnections/)
    expect(() => sso({ membershipLimit: 1.5 })).toThrow(/membershipLimit/)
    expect(() => pluginAuth([organization(), sso()])).not.toThrow()
    await expect(start).rejects.toThrow(/organization plugin/)
  })
})
