import { createEndpoint } from '@authward/core'
import { describe, expect, it } from 'vitest'
import { admin, organization, phoneNumber, riskChecks, scim, sso } from '../../src/index'
import { adminAuth } from '../fixtures/admin'
import { Browser, PASSWORD, pluginAuth, proveSession, signedUp } from '../fixtures/harness'
import { scimAuth } from '../fixtures/scim'

type Code = { code: string }
const eq = (field: string, value: unknown) => [{ field, value }]

describe('admin: impersonation routes', () => {
  const start = (paths: string[], extra: Parameters<typeof pluginAuth>[0] = []) =>
    pluginAuth([admin({ impersonationAllowedPaths: paths }), ...extra])

  it('can never open a route that gives access, in any plugin', () => {
    // Arrange
    const own = createEndpoint(
      '/billing/card',
      { method: 'POST', blockImpersonation: true },
      () => 1,
    )
    const plugins = [
      organization(),
      phoneNumber({ sendOTP: () => undefined }),
      { id: 'billing', endpoints: { own } },
    ]

    // Act & Assert
    for (const path of [
      '/phone-number/verify',
      '/organization/invite-member',
      '/admin/set-role',
      '/billing/card',
    ])
      expect(() => start([path], plugins)).toThrow(/can never be opened/)
    expect(() => start(['/organisation/leave'], plugins)).toThrow(/not the path of any route/)
    expect(() => start(['/organization/leave'], plugins)).not.toThrow()
  })

  it('lets support see what the user sees: checks and switching work, changes do not', async () => {
    // Arrange
    const { auth } = pluginAuth([admin(), organization()])
    const person = async (name: string) => {
      const browser = new Browser(auth)
      const email = `${name}@example.com`
      const up = await browser.json<{ user: { id: string } }>('/sign-up/email', {
        body: { name, email, password: PASSWORD },
      })
      return { browser, id: up.data.user.id }
    }
    const [boss, bob] = [await person('boss'), await person('bob')]
    const { store } = await auth.$context
    await store.update('user', eq('id', boss.id), { role: 'admin' })
    await proveSession(auth, boss.browser)
    const org = await bob.browser.json<{ organization: { id: string } }>('/organization/create', {
      body: { name: 'Acme', slug: 'acme' },
    })
    const organizationId = org.data.organization.id
    await boss.browser.json('/admin/impersonate-user', { body: { userId: bob.id } })
    const call = (path: string, body: object) => boss.browser.json<Code>(path, { body })

    // Act
    const allowed = [
      await call('/organization/set-active', { organizationId }),
      await call('/organization/has-permission', { permission: 'member:delete' }),
      await call('/organization/check-slug', { slug: 'other' }),
      await call('/organization/check-relation', { objectType: 'd', objectId: '1', relation: 'v' }),
      await call('/organization/set-active-team', { teamId: null }),
    ]
    const refused = await call('/organization/leave', { organizationId })

    // Assert
    expect(allowed.map(({ status }) => status)).toEqual(Array(5).fill(200))
    expect(refused.data.code).toBe('IMPERSONATION_FORBIDDEN')
  })
})

describe('admin: users who lost access', () => {
  it('ends a session that started while the ban was being placed', async () => {
    // Arrange: the ban lands after the user was read, as during a slow password check.
    let duringSignIn = async () => undefined as unknown
    const slow = { id: 'slow', signIn: { inspect: async () => void (await duringSignIn()) } }
    const { auth } = pluginAuth([slow, admin()])
    const browser = new Browser(auth)
    await browser.json('/sign-up/email', {
      body: { name: 'Bob', email: 'bob@example.com', password: PASSWORD },
    })
    const { store } = await auth.$context
    await store.deleteMany('session', [])
    duringSignIn = () => store.updateMany('user', [], { banned: true })

    // Act
    const signIn = await browser.json<Code>('/sign-in/email', {
      body: { email: 'bob@example.com', password: PASSWORD },
    })

    // Assert
    expect(signIn.data.code).toBe('SIGN_IN_BLOCKED')
    expect(await store.count('session')).toBe(0)
  })

  it('refuses to impersonate someone their directory turned off', async () => {
    // Arrange
    const { auth } = pluginAuth([
      admin(),
      organization(),
      sso({ resolveTxt: async () => [] }),
      scim(),
    ])
    const { store, now } = await auth.$context
    const boss = new Browser(auth)
    const up = await boss.json<{ user: { id: string } }>('/sign-up/email', {
      body: { name: 'Boss', email: 'boss@example.com', password: PASSWORD },
    })
    await store.update('user', eq('id', up.data.user.id), { role: 'admin' })
    await proveSession(auth, boss)
    const bob = await store.create<{ id: string }>('user', {
      name: 'Bob',
      email: 'bob@acme.com',
      emailVerified: true,
    })
    await store.create('ssoDomain', {
      organizationId: 'acme',
      domain: 'acme.com',
      claimKey: 'acme.com',
      verificationToken: 'x',
      verifiedAt: now(),
    })
    await store.create('scimUser', {
      organizationId: 'acme',
      userId: bob?.id,
      userName: 'bob',
      active: false,
      removed: false,
    })

    // Act
    const started = await boss.json<Code>('/admin/impersonate-user', { body: { userId: bob?.id } })

    // Assert
    expect(started.data.code).toBe('ADMIN_PERMISSION_DENIED')
  })
})

describe('admin: records and lists', () => {
  it('never records a removal that was refused, and says who did one that was not', async () => {
    // Arrange
    let hold = true
    const beforeDelete = () => {
      if (hold) throw new Error('legal hold')
    }
    const { events, person } = adminAuth(
      {},
      { user: { deleteUser: { enabled: true, beforeDelete } } },
    )
    const ada = await person('Ada', 'admin')
    const bob = await person('Bob')
    const remove = () => ada.browser.json('/admin/remove-user', { body: { userId: bob.id } })
    const types = () => events.map((event) => event.type).filter((type) => /delet|remov/.test(type))

    // Act
    await remove()
    const refused = types()
    hold = false
    await remove()

    // Assert
    expect(refused).toEqual(['admin.user-removal-requested'])
    expect(events.at(-1)).toMatchObject({ type: 'user.deleted', userId: bob.id, actorId: ada.id })
  })

  it('finds people by a role they hold among others', async () => {
    // Arrange
    const { person } = adminAuth({}, {}, true)
    const roles = ['admin', 'admin,support', 'support,admin', 'a,admin,b', 'superadmin', 'user']
    const browsers: Browser[] = []
    for (const [index, role] of roles.entries())
      browsers.push((await person(`P${index}`, role)).browser)

    // Act
    const found = await browsers[0]?.json<{ total: number; users: { role: string }[] }>(
      '/admin/list-users?filterField=role&filterValue=admin&searchValue=example.com',
    )

    // Assert
    expect(found?.data.total).toBe(4)
    expect(found?.data.users.map(({ role }) => role).sort()).toEqual(roles.slice(0, 4).sort())
  })
})

describe('risk checks: accounts made by others', () => {
  it('do not know the device of the directory that made them', async () => {
    // Arrange
    const app = scimAuth()
    const { token } = await app.setUp()
    const made = await app.call(token, '/Users', 'POST', app.oktaUser('ada@acme.com'))
    const risky = pluginAuth([riskChecks(), admin()])
    const { store } = await risky.auth.$context
    const emit = async (event: object) =>
      (await risky.auth.$context).events.emit(
        {
          type: 'user.created',
          userId: 'u',
          ipAddress: null,
          userAgent: 'x',
          at: new Date(),
          ...event,
        },
        await risky.auth.$context,
      )

    // Act
    await emit({ actorId: 'admin' })
    await emit({ detail: { method: 'scim' } })
    const byOthers = await store.count('riskEvent')
    await signedUp(risky.auth)

    // Assert
    expect(made.status).toBe(201)
    expect([byOthers, await store.count('riskEvent')]).toEqual([0, 1])
  })
})
