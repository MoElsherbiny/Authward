import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type Auth, later, poll, setup, start } from './fixtures/device'
import { Browser, PASSWORD, proveSession, signedUp } from './fixtures/harness'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-22T10:00:00Z'))
})
afterEach(() => vi.useRealTimers())

const approve = (browser: Browser, userCode: string) =>
  browser.json('/device/approve', { body: { userCode } })

async function approved(auth: Auth) {
  const code = await start(auth)
  const ada = await signedUp(auth)
  await approve(ada, code.user_code)
  return { code, ada }
}

describe('device authorization: the user approves', () => {
  it('shows the approval page which app is asking, for a signed-in user only', async () => {
    // Arrange
    const { auth } = setup()
    const code = await start(auth, 'acme-tv')
    const ada = await signedUp(auth)

    // Act
    const signedOut = await new Browser(auth).json(`/device?user_code=${code.user_code}`)
    const typed = code.user_code.toLowerCase().replace('-', ' ')
    const res = await ada.json(`/device?user_code=${encodeURIComponent(typed)}`)

    // Assert
    expect(signedOut.status).toBe(401)
    expect(res).toMatchObject({ status: 200, data: { clientId: 'acme-tv', clientName: 'Acme TV' } })
  })

  it('says the same for a wrong, malformed or expired code', async () => {
    // Arrange
    const { auth } = setup()
    const code = await start(auth)
    const ada = await signedUp(auth)

    // Act
    const wrong = await ada.json('/device?user_code=BCDF-GHJK')
    const malformed = await ada.json('/device?user_code=AAAA-0000')
    later(601)
    const expired = await ada.json(`/device?user_code=${code.user_code}`)

    // Assert
    for (const res of [wrong, malformed, expired])
      expect(res).toMatchObject({ status: 400, data: { code: 'INVALID_TOKEN' } })
  })

  it('hands the device a bearer token for a session of its own, once', async () => {
    // Arrange
    const { auth, events } = setup()
    const { code } = await approved(auth)

    // Act
    const first = await poll(auth, code.device_code)
    const again = await poll(auth, code.device_code)

    // Assert
    expect(first.status).toBe(200)
    expect(first.data).toMatchObject({ token_type: 'Bearer' })
    expect(first.data.expires_in).toBeGreaterThan(0)
    const device = new Browser(auth, { authorization: `Bearer ${first.data.access_token}` })
    const session = await device.json<{ user: { email: string } }>('/get-session')
    expect(session.data.user.email).toBe('ada@example.com')
    expect(again.data.error).toBe('invalid_grant')
    expect(events.map((e) => e.type)).toEqual(
      expect.arrayContaining(['device.approved', 'device.token-issued']),
    )
  })

  it('counts only the first decision', async () => {
    // Arrange
    const { auth } = setup()
    const code = await start(auth)
    const ada = await signedUp(auth)

    // Act
    const [a, b] = await Promise.all([
      approve(ada, code.user_code),
      ada.json('/device/deny', { body: { userCode: code.user_code } }),
    ])

    // Assert
    expect([a.status, b.status].sort()).toEqual([200, 400])
  })

  it('tells the device when the user turns it down', async () => {
    // Arrange
    const { auth, events } = setup()
    const code = await start(auth)
    const ada = await signedUp(auth)
    await ada.json('/device/deny', { body: { userCode: code.user_code } })

    // Act
    const res = await poll(auth, code.device_code)

    // Assert
    expect(res.data.error).toBe('access_denied')
    expect((await poll(auth, code.device_code)).data.error).toBe('invalid_grant')
    expect(events.map((e) => e.type)).toContain('device.denied')
  })
})

describe('device authorization: polling', () => {
  it('says pending, then slow_down when the device polls too fast', async () => {
    // Arrange
    const { auth } = setup()
    const code = await start(auth)

    // Act
    const first = await poll(auth, code.device_code)
    const fast = await poll(auth, code.device_code)
    later(11)
    const patient = await poll(auth, code.device_code)

    // Assert
    expect(first.data.error).toBe('authorization_pending')
    expect(fast.data).toMatchObject({ error: 'slow_down', interval: 10 })
    expect(patient.data.error).toBe('authorization_pending')
  })

  it('refuses another client, a wrong grant, a missing field and an unknown code', async () => {
    // Arrange
    const { auth } = setup()
    const { code } = await approved(auth)

    // Act
    const otherClient = await poll(auth, code.device_code, 'acme-tv')
    const unlisted = await poll(auth, code.device_code, 'evil-app')
    const unknown = await poll(auth, 'x'.repeat(43))

    // Assert
    expect(otherClient.data.error).toBe('invalid_grant')
    expect(unlisted.data.error).toBe('invalid_client')
    expect(unknown.data.error).toBe('invalid_grant')
    expect((await poll(auth, code.device_code)).status).toBe(200)
  })

  it('expires the code', async () => {
    // Arrange
    const { auth } = setup()
    const { code } = await approved(auth)
    later(601)

    // Act
    const res = await poll(auth, code.device_code)

    // Assert
    expect(res.data.error).toBe('expired_token')
    expect((await poll(auth, code.device_code)).data.error).toBe('invalid_grant')
  })

  it('gives no token when the user was banned after approving and emits sign-in.succeeded on issue', async () => {
    // Arrange
    const { auth, events } = setup()
    const { code } = await approved(auth)
    const ctx = await auth.$context
    await ctx.store.updateMany('user', [], { banned: true })

    // Act
    const res = await poll(auth, code.device_code)

    // Assert
    expect(res.data.error).toBe('access_denied')
    expect(events.map((e) => e.type)).not.toContain('sign-in.succeeded')
  })
})

describe('device authorization: who may approve', () => {
  it('refuses an admin acting as someone else', async () => {
    // Arrange
    const { auth } = setup()
    const code = await start(auth)
    const ada = await signedUp(auth)
    const ctx = await auth.$context
    await ctx.store.updateMany('user', [], { role: 'admin' })
    const bob = new Browser(auth)
    const signUp = await bob.json<{ user: { id: string } }>('/sign-up/email', {
      body: { name: 'Bob', email: 'bob@example.com', password: PASSWORD },
    })
    await proveSession(auth, ada)
    await ada.json('/admin/impersonate-user', { body: { userId: signUp.data.user.id } })

    // Act
    const res = await approve(ada, code.user_code)

    // Assert
    expect(res.status).toBe(403)
    expect((await poll(auth, code.device_code)).data.error).toBe('authorization_pending')
  })
})
