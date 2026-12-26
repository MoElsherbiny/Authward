import { describe, expect, it } from 'vitest'
import { BASE, openAdmin } from './fixtures'

type Row = Record<string, unknown>

async function events(auth: Awaited<ReturnType<typeof openAdmin>>['auth']): Promise<Row[]> {
  const context = await auth.$context
  return (await context.store.findMany('auditEvent', {})) as Row[]
}

async function userRow(auth: Awaited<ReturnType<typeof openAdmin>>['auth'], id: string) {
  const context = await auth.$context
  return (await context.store.findOne('user', [{ field: 'id', value: id }])) as Row | null
}

describe('user actions', () => {
  it('bans and unbans a user through the admin plugin, with audit events', async () => {
    // Arrange
    const { auth, boss, person, token } = await openAdmin()
    const ada = await person('Ada')

    // Act
    const banned = await boss.browser.form('/actions/ban', {
      token,
      userId: ada.id,
      length: '3600',
      reason: 'Spam',
    })
    const row = await userRow(auth, ada.id)
    const unbanned = await boss.browser.form('/actions/unban', { token, userId: ada.id })

    // Assert
    expect(banned.headers.get('location')).toBe(`/auth-admin/users/${ada.id}?done=banned`)
    expect(row?.banned).toBe(true)
    expect(row?.banReason).toBe('Spam')
    expect(unbanned.headers.get('location')).toContain('done=unbanned')
    expect((await userRow(auth, ada.id))?.banned).toBe(false)
    const types = (await events(auth)).map((event) => event.type)
    expect(types).toContain('admin.user-banned')
    expect(types).toContain('admin.user-unbanned')
  })

  it('refuses a ban length that is not on the list', async () => {
    // Arrange
    const { boss, person, token } = await openAdmin()
    const ada = await person('Ada')

    // Act
    const sent = await boss.browser.form('/actions/ban', { token, userId: ada.id, length: '7' })

    // Assert
    expect(sent.headers.get('location')).toContain('error=VALIDATION_ERROR')
  })

  it('sets a role and records who changed it', async () => {
    // Arrange
    const { auth, boss, person, token } = await openAdmin()
    const ada = await person('Ada')

    // Act
    const sent = await boss.browser.form('/actions/set-role', {
      token,
      userId: ada.id,
      role: 'admin',
    })

    // Assert
    expect(sent.headers.get('location')).toContain('done=role-set')
    expect((await userRow(auth, ada.id))?.role).toBe('admin')
    const event = (await events(auth)).find((row) => row.type === 'admin.role-changed')
    expect(event?.actorId).toBe(boss.id)
    expect(event?.userId).toBe(ada.id)
  })

  it('ends one session and then all sessions', async () => {
    // Arrange
    const { auth, boss, person, token } = await openAdmin()
    const ada = await person('Ada')
    const context = await auth.$context
    const where = [{ field: 'userId', value: ada.id }]
    const [first] = (await context.store.findMany('session', { where })) as Row[]

    // Act
    const one = await boss.browser.form('/actions/revoke-session', {
      token,
      userId: ada.id,
      sessionId: String(first?.id),
    })
    await ada.browser.api('/sign-in/email', { email: ada.email, password: 'correct horse battery' })
    const all = await boss.browser.form('/actions/revoke-sessions', { token, userId: ada.id })

    // Assert
    expect(one.headers.get('location')).toContain('done=session-revoked')
    expect(all.headers.get('location')).toContain('done=sessions-revoked')
    expect(await context.store.count('session', where)).toBe(0)
  })

  it('removes a user only when the typed email matches', async () => {
    // Arrange
    const { auth, boss, person, token } = await openAdmin()
    const ada = await person('Ada')

    // Act
    const wrong = await boss.browser.form('/actions/remove-user', {
      token,
      userId: ada.id,
      confirm: 'someone@example.com',
    })
    const kept = await userRow(auth, ada.id)
    const right = await boss.browser.form('/actions/remove-user', {
      token,
      userId: ada.id,
      confirm: 'ADA@example.com',
    })

    // Assert
    expect(wrong.headers.get('location')).toContain('error=CONFIRMATION_MISMATCH')
    expect(kept).not.toBeNull()
    expect(right.headers.get('location')).toBe('/auth-admin/users?done=removed')
    expect(await userRow(auth, ada.id)).toBeNull()
    expect((await events(auth)).map((event) => event.type)).toContain(
      'admin.user-removal-requested',
    )
  })

  it('passes the admin plugin refusal through, such as acting on yourself', async () => {
    // Arrange
    const { boss, token } = await openAdmin()

    // Act
    const sent = await boss.browser.form('/actions/ban', { token, userId: boss.id, length: '0' })

    // Assert
    expect(sent.headers.get('location')).toContain('error=CANNOT_ACT_ON_SELF')
  })

  it('answers a missing user id, an unknown user and an unknown action', async () => {
    // Arrange
    const { boss, token } = await openAdmin()

    // Act
    const noId = await boss.browser.form('/actions/unban', { token })
    const ghost = await boss.browser.form('/actions/remove-user', {
      token,
      userId: 'ghost',
      confirm: 'x@y.z',
    })
    const unknown = await boss.browser.form('/actions/explode', { token, userId: boss.id })

    // Assert
    expect(noId.headers.get('location')).toBe('/auth-admin/users?error=VALIDATION_ERROR')
    expect(ghost.headers.get('location')).toContain('error=ADMIN_USER_NOT_FOUND')
    expect(unknown.headers.get('location')).toContain('error=NOT_FOUND')
  })

  it('signs out and clears the session cookie', async () => {
    // Arrange
    const { boss, token } = await openAdmin({ afterSignOutURL: '/bye' })

    // Act
    const sent = await boss.browser.form('/actions/sign-out', { token })
    const after = await boss.browser.page()

    // Assert
    expect(sent.headers.get('location')).toBe('/bye')
    expect(after.status).toBe(401)
  })
})

describe('forged requests', () => {
  it('refuses a form without the token, with a wrong token or another session token', async () => {
    // Arrange
    const { auth, boss, person, token } = await openAdmin()
    const ada = await person('Ada')
    const other = await person('Other', 'admin')
    const otherHome = await other.browser.page()
    const otherToken = /name="token" value="([^"]+)"/.exec(otherHome.html)?.[1] ?? ''

    // Act
    const missing = await boss.browser.form('/actions/ban', { userId: ada.id, length: '0' })
    const wrong = await boss.browser.form('/actions/ban', {
      token: `${token}x`,
      userId: ada.id,
      length: '0',
    })
    const borrowed = await boss.browser.form('/actions/ban', {
      token: otherToken,
      userId: ada.id,
      length: '0',
    })

    // Assert
    for (const answer of [missing, wrong, borrowed])
      expect(answer.headers.get('location')).toBe('/auth-admin?error=INVALID_FORM')
    expect((await userRow(auth, ada.id))?.banned).not.toBe(true)
  })

  it('refuses a cross-site origin, a missing origin and a JSON body', async () => {
    // Arrange
    const { boss, person, token } = await openAdmin()
    const ada = await person('Ada')
    const fields = { token, userId: ada.id, length: '0' }

    // Act
    const evil = await boss.browser.form('/actions/ban', fields, { origin: 'https://evil.test' })
    const none = await boss.browser.form('/actions/ban', fields, {})
    const json = await boss.browser.form('/actions/ban', fields, {
      origin: BASE,
      'content-type': 'application/json',
    })

    // Assert
    for (const answer of [evil, none, json])
      expect(answer.headers.get('location')).toBe('/auth-admin?error=INVALID_FORM')
  })

  it('refuses actions from someone who is not an admin', async () => {
    // Arrange
    const { person } = await openAdmin()
    const mallory = await person('Mallory')
    const ada = await person('Ada')

    // Act
    const sent = await mallory.browser.form('/actions/ban', {
      token: 'x',
      userId: ada.id,
      length: '0',
    })

    // Assert
    expect(sent.status).toBe(403)
  })
})
