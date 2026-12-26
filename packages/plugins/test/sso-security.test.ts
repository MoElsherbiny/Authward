import { describe, expect, it } from 'vitest'
import { admin, scim, twoFactor } from '../src/index'
import { Browser } from './fixtures/harness'
import { FakeIdp } from './fixtures/idp'
import { ssoAuth } from './fixtures/sso'
import { enableTotp } from './fixtures/two-factor'

const eq = (field: string, value: unknown) => [{ field, value }]

describe('sso security: pre-gate isolation', () => {
  it('blocks a banned user before linking accounts, syncing roles or emitting sso.sign-in', async () => {
    // Arrange
    const { auth, events, person, setUp, signInAs, members } = ssoAuth({}, undefined, [admin()])
    const { organizationId } = await setUp()
    const ada = await person('ada@acme.com')
    await auth.api.addMember({ body: { organizationId, userId: ada.id, role: 'member' } })
    const { store } = await auth.$context
    await store.update('user', eq('id', ada.id), { banned: true, banReason: 'suspended' })

    // Act
    const res = await signInAs(
      { sub: 'okta-ada', email: 'ada@acme.com', groups: ['admins'] },
      { email: 'ada@acme.com', errorCallbackURL: '/oops' },
    )
    const accounts = await store.findMany<{ providerId: string }>('account', {
      where: eq('userId', ada.id),
    })
    const role = (await members(organizationId)).find((m) => m.userId === ada.id)?.role

    // Assert
    expect(res.location).toBe('/oops?error=sign_in_blocked')
    expect(res.browser.has('session_token')).toBe(false)
    expect(accounts.some((a) => a.providerId.startsWith('sso-'))).toBe(false)
    expect(role).toBe('member')
    expect(events.some((e) => e.type === 'sso.sign-in')).toBe(false)
  })

  it('blocks a SCIM-deactivated user before linking, syncing roles or emitting sso.sign-in', async () => {
    // Arrange
    const { auth, events, person, setUp, signInAs, members } = ssoAuth({}, undefined, [scim()])
    const { organizationId } = await setUp()
    const bob = await person('bob@acme.com')
    await auth.api.addMember({ body: { organizationId, userId: bob.id, role: 'member' } })
    const { store } = await auth.$context
    await store.create('scimUser', {
      organizationId,
      userId: bob.id,
      userName: 'bob@acme.com',
      externalId: 'ext-bob',
      displayName: 'Bob',
      active: false,
      removed: false,
    })

    // Act
    const res = await signInAs(
      { sub: 'okta-bob', email: 'bob@acme.com', groups: ['admins'] },
      { email: 'bob@acme.com', errorCallbackURL: '/oops' },
    )
    const accounts = await store.findMany<{ providerId: string }>('account', {
      where: eq('userId', bob.id),
    })
    const role = (await members(organizationId)).find((m) => m.userId === bob.id)?.role

    // Assert
    expect(res.location).toBe('/oops?error=sign_in_blocked')
    expect(res.browser.has('session_token')).toBe(false)
    expect(accounts.some((a) => a.providerId.startsWith('sso-'))).toBe(false)
    expect(role).toBe('member')
    expect(events.some((e) => e.type === 'sso.sign-in')).toBe(false)
  })

  it('defers membership sync and sso.sign-in until a 2FA challenge succeeds', async () => {
    // Arrange
    const { auth, events, person, setUp, signInAs, members } = ssoAuth({}, undefined, [twoFactor()])
    const { organizationId } = await setUp()
    const carol = await person('carol@acme.com')
    await auth.api.addMember({ body: { organizationId, userId: carol.id, role: 'member' } })
    const { backupCodes } = await enableTotp(carol.browser)
    const fresh = new Browser(auth)

    // Act: IdP callback triggers 2FA challenge
    const challenged = await signInAs(
      { sub: 'okta-carol', email: 'carol@acme.com', groups: ['admins'] },
      { email: 'carol@acme.com', callbackURL: '/app' },
      fresh,
    )
    const roleBefore = (await members(organizationId)).find((m) => m.userId === carol.id)?.role
    const eventsBefore = events.filter((e) => e.type === 'sso.sign-in')

    // Act: user completes second factor challenge
    const verified = await fresh.json('/two-factor/verify', {
      body: { method: 'backup-code', code: backupCodes[0] },
    })
    const roleAfter = (await members(organizationId)).find((m) => m.userId === carol.id)?.role
    const eventsAfter = events.filter((e) => e.type === 'sso.sign-in')

    // Assert
    expect(challenged.location).toContain('challenge=totp')
    expect(roleBefore).toBe('member')
    expect(eventsBefore).toHaveLength(0)
    expect(verified.status).toBe(200)
    expect(roleAfter).toBe('admin')
    expect(eventsAfter).toHaveLength(1)
  })
})

describe('sso security: SSRF re-check on cached discovery', () => {
  it('re-checks host before token fetch even while discovery is cached', async () => {
    // Arrange
    let ip = '93.184.215.14'
    const idp = new FakeIdp('rebind-token')
    const { setUp, signInAs } = ssoAuth({ resolveHost: async () => [ip] }, [idp])
    await setUp()
    ip = '127.0.0.1'

    // Act
    const res = await signInAs(
      { sub: 'okta-ada', email: 'ada@acme.com' },
      { email: 'ada@acme.com', errorCallbackURL: '/oops' },
    )

    // Assert
    expect(res.browser.has('session_token')).toBe(false)
    expect(res.location).toContain('error=')
    expect(idp.tokenRequests).toHaveLength(0)
  })

  it('re-checks host before userinfo fetch even after token exchange succeeded', async () => {
    // Arrange
    let ip = '93.184.215.14'
    let userinfoHits = 0
    const idp = new FakeIdp('rebind-userinfo')
    idp.claimFromUserInfo = 'groups'
    const original = idp.handle.bind(idp)
    idp.handle = async (url, init) => {
      if (url.endsWith('/userinfo')) userinfoHits++
      const res = await original(url, init)
      if (url.endsWith('/token')) ip = '169.254.169.254'
      return res
    }
    const { setUp, signInAs } = ssoAuth({ resolveHost: async () => [ip] }, [idp])
    await setUp()

    // Act
    const res = await signInAs(
      { sub: 'okta-ada', email: 'ada@acme.com', groups: ['admins'] },
      { email: 'ada@acme.com', errorCallbackURL: '/oops' },
    )

    // Assert
    expect(userinfoHits).toBe(0)
    expect(res.browser.has('session_token')).toBe(false)
    expect(res.location).toContain('error=')
  })
})
