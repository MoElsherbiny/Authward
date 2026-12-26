import { afterEach, describe, expect, it, vi } from 'vitest'
import { ssoAuth } from './fixtures/sso'

const DAY = 86_400_000
const ADA = { sub: 'okta-ada', email: 'ada@acme.com' }

afterEach(() => void vi.useRealTimers())
const later = (days: number) => vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + days * DAY })

describe('sso domains over time', () => {
  it('suspends a domain only after its record was gone for the whole grace period', async () => {
    // Arrange
    const { auth, events, txt, setUp, signInAs } = ssoAuth({ domainGracePeriod: 3 })
    await setUp()
    const check = () => auth.api.recheckSsoDomains({ body: {} })
    const tooSoon = await check()

    // Act
    later(1)
    const healthy = await check()
    txt.clear()
    later(1)
    const missing = await check()
    const during = await signInAs(ADA)
    later(3)
    const gone = await check()
    const start = signInAs(ADA)

    // Assert
    expect(tooSoon.checked).toBe(0)
    expect(healthy).toMatchObject({ checked: 1, failing: 0, suspended: 0 })
    expect(missing).toMatchObject({ checked: 1, failing: 1, suspended: 0 })
    expect(during.browser.has('session_token')).toBe(true)
    expect(gone).toMatchObject({ checked: 1, failing: 0, suspended: 1 })
    await expect(start).rejects.toThrow('SSO_NOT_FOUND')
    const seen = events.map((event) => event.type).filter((type) => type.startsWith('sso.domain-'))
    expect(seen).toEqual([
      'sso.domain-verified',
      'sso.domain-record-missing',
      'sso.domain-suspended',
    ])
  })

  it('never counts a DNS outage against a domain', async () => {
    // Arrange
    let down = false
    const published = new Map<string, string[]>()
    const { auth, organizationOf } = ssoAuth({
      resolveTxt: async (name) => {
        if (down) throw new Error('SERVFAIL')
        return published.get(name) ?? []
      },
    })
    const { organizationId } = await organizationOf('Acme', 'owner@acme.com')
    const body = { organizationId, domain: 'acme.com' }
    const { record } = await auth.api.createSsoDomain({ body })
    published.set(record.name, [record.value])
    await auth.api.verifySsoDomain({ body })

    // Act
    down = true
    later(30)
    const first = await auth.api.recheckSsoDomains({ body: {} })
    later(30)
    const second = await auth.api.recheckSsoDomains({ body: {} })

    // Assert
    for (const result of [first, second])
      expect(result).toMatchObject({ checked: 1, unreachable: 1, suspended: 0 })
    const [domain] = await auth.api.listSsoDomains({ query: { organizationId } })
    expect(domain?.domain.verifiedAt).not.toBeNull()
  })

  it('moves a domain to the organization that proves it now, once the old proof is gone', async () => {
    // Arrange
    const { events, organizationOf, setUp, signInAs, verifyDomain } = ssoAuth()
    const old = await setUp()
    await signInAs(ADA)
    const buyer = await organizationOf('Buyer', 'boss@buyer.com')

    // Act: the buyer replaces the record in DNS.
    const claimed = await verifyDomain(buyer.organizationId, 'acme.com')
    const throughOld = signInAs(ADA, { providerId: 'acme' })

    // Assert
    expect(claimed.verifiedAt).toBeInstanceOf(Date)
    expect((await throughOld).location).toContain('error=sso_email_not_allowed')
    expect(events.find((event) => event.type === 'sso.domain-suspended')?.detail).toEqual({
      organizationId: old.organizationId,
      domain: 'acme.com',
      reason: 'transferred',
    })
  })

  it('finds the verified owner among any number of pending claims', async () => {
    // Arrange
    const { auth, organizationOf, verifyDomain, connect, signInAs } = ssoAuth()
    const { store } = await auth.$context
    for (let index = 0; index < 120; index++)
      await store.create('ssoDomain', {
        organizationId: `squatter-${index}`,
        domain: 'acme.com',
        claimKey: `pending:${index}`,
        verificationToken: 'x',
        verifiedAt: null,
      })
    const acme = await organizationOf('Acme', 'owner@acme.com')
    await verifyDomain(acme.organizationId, 'acme.com')
    await connect(acme.organizationId, 'acme')

    // Act
    const { browser } = await signInAs(ADA)

    // Assert
    expect(browser.has('session_token')).toBe(true)
  })
})
