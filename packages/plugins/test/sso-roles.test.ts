import { describe, expect, it } from 'vitest'
import { FakeIdp } from './fixtures/idp'
import { ssoAuth } from './fixtures/sso'

const ADA = { sub: 'okta-ada', email: 'ada@acme.com', name: 'Ada' }

async function acme(extra = {}, options = {}) {
  const setup = ssoAuth(options)
  const { organizationId } = await setup.setUp(extra)
  const { store } = await setup.auth.$context
  const adaRow = async () => {
    const user = await store.findOne<{ id: string }>('user', [{ field: 'email', value: ADA.email }])
    return [{ field: 'userId', value: user?.id }]
  }
  const role = async () => (await store.findOne<{ role: string }>('member', await adaRow()))?.role
  const setRole = async (next: string) => store.update('member', await adaRow(), { role: next })
  return { ...setup, organizationId, role, setRole, store, adaRow }
}

describe('sso roles', () => {
  it('leaves a role given in the app alone when the connection maps no groups', async () => {
    // Arrange
    const { signInAs, role, setRole } = await acme({ groupsClaim: null, roleMapping: {} })
    await signInAs(ADA)
    await setRole('admin')

    // Act
    await signInAs(ADA)

    // Assert
    expect(await role()).toBe('admin')
  })

  it('leaves it alone, and says so, when a mapped provider sends no groups claim', async () => {
    // Arrange
    const { events, signInAs, role, setRole } = await acme()
    await signInAs({ ...ADA, groups: [] })
    await setRole('admin')

    // Act
    await signInAs(ADA)
    const missing = await role()
    await signInAs({ ...ADA, groups: [] })
    const empty = await role()

    // Assert
    expect([missing, empty]).toEqual(['admin', 'member'])
    expect(events.filter((event) => event.type === 'sso.groups-missing')).toHaveLength(1)
  })

  it('goes by the order of the mapping, not of the groups', async () => {
    // Arrange
    const roleMapping = [
      { group: '20', role: 'admin' },
      { group: '10', role: 'member' },
    ]
    const { signInAs, role } = await acme({ roleMapping })

    // Act
    await signInAs({ ...ADA, groups: ['10', '20'] })

    // Assert
    expect(await role()).toBe('admin')
  })

  it('reads groups from userinfo when the ID token leaves them out', async () => {
    // Arrange
    const { idp, signInAs, role } = await acme()
    idp.claimFromUserInfo = 'groups'

    // Act
    await signInAs({ ...ADA, groups: ['admins'] })

    // Assert
    expect(await role()).toBe('admin')
  })

  it('joins no one past the organization limit, and leaves an event', async () => {
    // Arrange
    const { events, signInAs, role } = await acme({}, { membershipLimit: 1 })

    // Act
    const { browser } = await signInAs({ ...ADA, groups: [] })

    // Assert
    expect(browser.has('session_token')).toBe(true)
    expect(await role()).toBeUndefined()
    expect(
      events.find((event) => event.type === 'organization.join-skipped')?.detail,
    ).toMatchObject({ via: 'sso', reason: 'member-limit' })
  })

  it('does not bring back someone an admin removed', async () => {
    // Arrange
    const { owner, organizationId, ...setup } = await (async () => {
      const base = ssoAuth()
      return { ...base, ...(await base.setUp()) }
    })()
    await setup.signInAs({ ...ADA, groups: [] })
    await owner.browser.json('/organization/remove-member', {
      body: { organizationId, memberIdOrEmail: ADA.email },
    })

    // Act
    await setup.signInAs({ ...ADA, groups: ['admins'] })

    // Assert
    expect(await setup.members(organizationId)).toHaveLength(1)
  })
})

describe('sso and the identity provider', () => {
  it('refuses an email the provider says is not verified, unless the connection trusts it', async () => {
    // Arrange
    const strict = await acme()
    const lenient = await acme({ trustUnverifiedEmail: true })

    // Act
    const refused = await strict.signInAs({ ...ADA, email_verified: false })
    const asText = await strict.signInAs({ ...ADA, email_verified: 'false' })
    const trusted = await lenient.signInAs({ ...ADA, email_verified: false })

    // Assert
    for (const { location } of [refused, asText])
      expect(location).toContain('error=sso_email_not_verified')
    expect(trusted.browser.has('session_token')).toBe(true)
  })

  it.each([
    { methods: ['client_secret_basic'], tokenAuth: undefined, basic: true },
    { methods: ['client_secret_basic', 'client_secret_post'], tokenAuth: undefined, basic: false },
    { methods: undefined, tokenAuth: undefined, basic: true },
    { methods: undefined, tokenAuth: 'post', basic: false },
    { methods: ['client_secret_post'], tokenAuth: 'basic', basic: true },
  ])('sends the client secret the way the issuer takes it: %o', async (row) => {
    // Arrange
    const idp = new FakeIdp()
    idp.tokenAuthMethods = row.methods
    const { setUp, signInAs } = ssoAuth({}, [idp])
    await setUp(row.tokenAuth ? { tokenAuth: row.tokenAuth } : {})

    // Act
    await signInAs(ADA)

    // Assert
    const sent = idp.tokenRequests.at(-1)
    expect(sent?.authorization?.startsWith('Basic ') ?? false).toBe(row.basic)
    expect(sent?.body.has('client_secret')).toBe(!row.basic)
  })
})
