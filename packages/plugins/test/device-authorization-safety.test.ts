import { memoryAdapter } from '@authward/memory'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { deviceAuthorization } from '../src/device-authorization/plugin'
import { CLIENTS, form, GRANT, later, poll, setup, start } from './fixtures/device'
import { BASE, pluginAuth, proveSession, signedUp } from './fixtures/harness'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-22T10:00:00Z'))
})
afterEach(() => vi.useRealTimers())

describe('device authorization: approving safely', () => {
  it('shows where and when the device asked', async () => {
    // Arrange
    const { auth } = setup()
    const code = await start(auth)
    later(30)
    const ada = await signedUp(auth)

    // Act
    const { data } = await ada.json(`/device?user_code=${code.user_code}`)

    // Assert
    expect(data).toMatchObject({
      ipAddress: '10.0.0.9',
      userAgent: null,
      requestedAt: '2026-12-22T10:00:00.000Z',
    })
  })

  it('needs a recent sign-in or second factor to approve, unless turned off', async () => {
    // Arrange
    const strict = setup()
    const loose = setup({ requireRecentSignIn: false })
    const ada = await signedUp(strict.auth)
    const eve = await signedUp(loose.auth)
    later(2 * 86_400)
    const body = async (auth: typeof strict.auth) => ({
      body: { userCode: (await start(auth)).user_code },
    })

    // Act
    const stale = await ada.json('/device/approve', await body(strict.auth))
    const deny = await ada.json('/device/deny', await body(strict.auth))
    await proveSession(strict.auth, ada)
    const proven = await ada.json('/device/approve', await body(strict.auth))
    const off = await eve.json('/device/approve', await body(loose.auth))

    // Assert
    expect(stale).toMatchObject({ status: 403, data: { code: 'SESSION_NOT_FRESH' } })
    expect([deny.status, proven.status, off.status]).toEqual([200, 200, 200])
  })

  it('gives nothing for an approval whose session was ended since', async () => {
    // Arrange
    const { auth } = setup()
    const code = await start(auth)
    const ada = await signedUp(auth)
    await ada.json('/device/approve', { body: { userCode: code.user_code } })
    await ada.json('/sign-out', { post: true })

    // Act
    const res = await poll(auth, code.device_code)

    // Assert
    expect(res.data.error).toBe('access_denied')
  })

  it('answers a browser app on another site, preflight included, and sets no cookie', async () => {
    // Arrange
    const { auth } = setup()
    const code = await start(auth)
    const ada = await signedUp(auth)
    await ada.json('/device/approve', { body: { userCode: code.user_code } })
    const send = (method: string) =>
      auth.handler(
        new Request(`${BASE}/api/auth/device/token`, {
          method,
          headers: {
            origin: 'https://tv.example.org',
            'content-type': 'application/x-www-form-urlencoded',
          },
          ...(method === 'POST'
            ? {
                body: new URLSearchParams({
                  grant_type: GRANT,
                  device_code: code.device_code,
                  client_id: 'acme-cli',
                }).toString(),
              }
            : {}),
        }),
      )

    // Act
    const preflight = await send('OPTIONS')
    const token = await send('POST')

    // Assert
    expect([preflight.status, token.status]).toEqual([204, 200])
    expect(token.headers.get('access-control-allow-origin')).toBe('*')
    expect(token.headers.getSetCookie()).toEqual([])
  })

  it('keeps codes working through a planned rotation of the app secret', async () => {
    // Arrange
    const database = memoryAdapter()
    const plugins = [deviceAuthorization({ clients: CLIENTS, verificationURI: '/device' })] as const
    const session = { bearer: true }
    const before = pluginAuth([...plugins], { session, database })
    const after = pluginAuth([...plugins], {
      session,
      database,
      secret: 'Zq8Wn3Lp6Rt1Vy4Bx7Cm2Dk5Fh9Gj0Hs3Ka8',
      previousSecrets: ['k9X2mQ7vL4pR8sT1wY6zA3bC5dE0fG2hJ7nM'],
    })
    const code = await start(before.auth as never)
    const ada = await signedUp(after.auth)

    // Act
    const approved = await ada.json('/device/approve', { body: { userCode: code.user_code } })
    const token = await poll(after.auth as never, code.device_code)

    // Assert
    expect([approved.status, token.status]).toEqual([200, 200])
  })

  it('clears requests nobody finished', async () => {
    // Arrange
    const { auth } = setup()
    await start(auth)
    await start(auth)
    later(600 + 3601)

    // Act
    await form(auth, '/device/code', { client_id: 'acme-cli' })

    // Assert
    const { store } = await auth.$context
    expect(await store.count('deviceCode')).toBe(1)
  })
})
