import { afterEach, describe, expect, it, vi } from 'vitest'
import { adminAuth } from '../fixtures/admin'

type Json = Record<string, unknown>

afterEach(() => void vi.useRealTimers())

describe('admin: managing accounts', () => {
  it('lists, searches and filters users without secrets', async () => {
    // Arrange
    const { person } = adminAuth()
    const ada = await person('Ada', 'admin')
    await person('Bob')
    await person('Bea')

    // Act
    const all = await ada.browser.json<{ users: Json[]; total: number }>('/admin/list-users')
    const search = await ada.browser.json<{ users: Json[]; total: number }>(
      '/admin/list-users?searchField=name&searchValue=B&sortBy=name&sortDirection=asc',
    )
    const admins = await ada.browser.json<{ total: number }>(
      '/admin/list-users?filterField=role&filterValue=admin',
    )
    const tooMany = await ada.browser.call('/admin/list-users?limit=1000')

    // Assert
    expect(all.data.total).toBe(3)
    expect(search.data.users.map((user) => user.name)).toEqual(['Bea', 'Bob'])
    expect(admins.data.total).toBe(1)
    expect(tooMany.status).toBe(400)
    expect(JSON.stringify(all.data)).not.toMatch(/password|hash/i)
  })

  it('creates a user with a role and a password that signs in', async () => {
    // Arrange
    const { person, signInAs, events } = adminAuth()
    const ada = await person('Ada', 'admin')

    // Act
    const created = await ada.browser.json<{ user: Json }>('/admin/create-user', {
      body: { email: 'Cy@Example.com', name: 'Cy', password: 'a long new pass', role: 'admin' },
    })
    const again = await ada.browser.json('/admin/create-user', {
      body: { email: 'cy@example.com', name: 'Cy' },
    })
    const weak = await ada.browser.call('/admin/create-user', {
      body: { email: 'dee@example.com', name: 'Dee', password: 'short' },
    })
    const signedIn = await signInAs('cy@example.com', 'a long new pass')

    // Assert
    expect(created.data.user).toMatchObject({ email: 'cy@example.com', role: 'admin' })
    expect(again.data).toMatchObject({ code: 'USER_ALREADY_EXISTS' })
    expect(weak.status).toBe(400)
    expect(signedIn.status).toBe(200)
    expect(events.find((e) => e.type === 'admin.user-created')).toMatchObject({
      actorId: ada.id,
    })
  })

  it('edits a profile but never the email, and rejects a script link as avatar', async () => {
    // Arrange
    const { person } = adminAuth()
    const ada = await person('Ada', 'admin')
    const bob = await person('Bob')

    // Act
    const edit = await ada.browser.json<{ user: Json }>('/admin/update-user', {
      body: { userId: bob.id, data: { name: 'Robert', email: 'evil@example.com' } },
    })
    const script = await ada.browser.call('/admin/update-user', {
      body: { userId: bob.id, data: { image: 'javascript:alert(1)' } },
    })

    // Assert
    expect(edit.data.user).toMatchObject({ name: 'Robert', email: 'bob@example.com' })
    expect(script.status).toBe(400)
  })

  it('bans: ends sessions, blocks every sign-in, and lifts when it runs out', async () => {
    // Arrange
    const { person, signInAs, events } = adminAuth()
    const ada = await person('Ada', 'admin')
    const bob = await person('Bob')

    // Act
    const ban = await ada.browser.json('/admin/ban-user', {
      body: { userId: bob.id, banReason: 'spam', banExpiresIn: 3600 },
    })
    const oldSession = await bob.browser.json('/get-session')
    const during = await signInAs(bob.email)
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 3_601_000 })
    const after = await signInAs(bob.email)
    const self = await ada.browser.json('/admin/ban-user', { body: { userId: ada.id } })

    // Assert
    expect(ban.status).toBe(200)
    expect(oldSession.data).toBeNull()
    expect(during.data).toMatchObject({ code: 'SIGN_IN_BLOCKED' })
    expect(after.status).toBe(200)
    expect(self.data).toMatchObject({ code: 'CANNOT_ACT_ON_SELF' })
    expect(events.find((e) => e.type === 'admin.user-banned')).toMatchObject({
      actorId: ada.id,
      userId: bob.id,
    })
  })

  it('keeps a banned user out through an email verification link too', async () => {
    // Arrange
    const links: string[] = []
    const { person, auth } = adminAuth(
      {},
      {
        emailVerification: {
          sendVerificationEmail: (data) => void links.push(data.url),
          sendOnSignUp: true,
          autoSignInAfterVerification: true,
        },
      },
    )
    const ada = await person('Ada', 'admin')
    const bob = await person('Bob')
    await person('Carol')
    await ada.browser.call('/admin/ban-user', { body: { userId: bob.id } })
    const [bobLink, carolLink] = links.slice(1)

    // Act
    const confirm = (link: string | undefined) => {
      const url = new URL(String(link))
      const init = { method: 'POST', headers: { origin: url.origin }, body: url.searchParams }
      return new Request(`${url.origin}${url.pathname}`, init)
    }
    const banned = await auth.handler(confirm(bobLink))
    const allowed = await auth.handler(confirm(carolLink))

    // Assert
    expect(banned.headers.getSetCookie().join(';')).not.toMatch(/session_token=[^;]/)
    expect(allowed.headers.getSetCookie().join(';')).toMatch(/session_token=[^;]/)
  })

  it('unbans, and an admin set password ends every session of the user', async () => {
    // Arrange
    const { person, signInAs } = adminAuth()
    const ada = await person('Ada', 'admin')
    const bob = await person('Bob')
    await ada.browser.call('/admin/ban-user', { body: { userId: bob.id } })

    // Act
    const unban = await ada.browser.json<{ user: Json }>('/admin/unban-user', {
      body: { userId: bob.id },
    })
    const bobAgain = await signInAs(bob.email)
    const set = await ada.browser.json('/admin/set-user-password', {
      body: { userId: bob.id, newPassword: 'a brand new phrase' },
    })
    const stale = await bobAgain.browser.json('/get-session')
    const oldPassword = await signInAs(bob.email)
    const newPassword = await signInAs(bob.email, 'a brand new phrase')

    // Assert
    expect(unban.data.user).toMatchObject({ banned: false, banReason: null })
    expect(set.status).toBe(200)
    expect(stale.data).toBeNull()
    expect(oldPassword.status).toBe(401)
    expect(newPassword.status).toBe(200)
  })

  it('removes a user, but never the admin themselves', async () => {
    // Arrange
    const { person, signInAs } = adminAuth()
    const ada = await person('Ada', 'admin')
    const bob = await person('Bob')

    // Act
    const self = await ada.browser.json('/admin/remove-user', { body: { userId: ada.id } })
    const remove = await ada.browser.json('/admin/remove-user', { body: { userId: bob.id } })
    const gone = await ada.browser.json(`/admin/get-user?userId=${bob.id}`)
    const login = await signInAs(bob.email)

    // Assert
    expect(self.data).toMatchObject({ code: 'CANNOT_ACT_ON_SELF' })
    expect(remove.status).toBe(200)
    expect(gone.data).toMatchObject({ code: 'ADMIN_USER_NOT_FOUND' })
    expect(login.status).toBe(401)
  })

  it('requires a second factor by default before changing roles', async () => {
    const { person } = adminAuth({}, {}, true)
    const actor = await person('Operator', 'admin')
    const target = await person('Target')
    const result = await actor.browser.json('/admin/set-role', {
      body: { userId: target.id, role: 'admin' },
    })
    expect(result.data).toMatchObject({ code: 'STEP_UP_REQUIRED' })
  })

  it('asks for a recent sign-in, or a recent second factor, before risky actions', async () => {
    // Arrange
    const fresh = adminAuth({ stepUpWithin: false }, { session: { freshAge: 60 } })
    const ada = await fresh.person('Ada', 'admin')
    const bob = await fresh.person('Bob')
    const stepUp = adminAuth({ stepUpWithin: 300 })
    const cy = await stepUp.person('Cy', 'admin')
    const dee = await stepUp.person('Dee')

    // Act
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 120_000 })
    const stale = await ada.browser.json('/admin/set-role', {
      body: { userId: bob.id, role: 'admin' },
    })
    const ban = await ada.browser.call('/admin/ban-user', { body: { userId: bob.id } })
    const noStepUp = await cy.browser.json('/admin/remove-user', { body: { userId: dee.id } })

    // Assert
    expect(stale.data).toMatchObject({ code: 'SESSION_NOT_FRESH' })
    expect(ban.status).toBe(200)
    expect(noStepUp.data).toMatchObject({ code: 'STEP_UP_REQUIRED' })
  })
})
