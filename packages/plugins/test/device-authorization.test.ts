import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { deviceAuthorization } from '../src/device-authorization/plugin'
import { CLIENTS, type Code, form, setup, start } from './fixtures/device'
import { BASE, Browser, pluginAuth } from './fixtures/harness'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-22T10:00:00Z'))
})
afterEach(() => vi.useRealTimers())

describe('device authorization: getting a code', () => {
  it('gives a device code, a short user code and where to type it', async () => {
    // Arrange
    const { auth, events } = setup()

    // Act
    const res = await form(auth, '/device/code', { client_id: 'acme-cli' })

    // Assert
    const code = res.data as unknown as Code
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(code.user_code).toMatch(/^[BCDFGHJKLMNPQRSTVWXZ]{4}-[BCDFGHJKLMNPQRSTVWXZ]{4}$/)
    expect(code.device_code.length).toBeGreaterThanOrEqual(43)
    expect(code.verification_uri).toBe(`${BASE}/device`)
    expect(code.verification_uri_complete).toBe(`${BASE}/device?user_code=${code.user_code}`)
    expect(code).toMatchObject({ expires_in: 600, interval: 5 })
    expect(events.map((e) => e.type)).toContain('device.code-issued')
  })

  it('refuses a client that is not listed, a missing id, a repeated field and JSON', async () => {
    // Arrange
    const { auth } = setup()
    const json = await new Browser(auth).call('/device/code', { body: { client_id: 'acme-cli' } })

    // Act
    const unknown = await form(auth, '/device/code', { client_id: 'evil-app' })
    const missing = await form(auth, '/device/code', {})
    const repeated = await auth.handler(
      new Request(`${BASE}/api/auth/device/code`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: 'client_id=acme-cli&client_id=acme-tv',
      }),
    )

    // Assert
    expect(unknown).toMatchObject({ status: 401, data: { error: 'invalid_client' } })
    expect(missing.status).toBeGreaterThanOrEqual(400)
    expect(repeated.status).toBe(400)
    expect(json.status).toBe(400)
  })

  it('stores only keyed hashes of both codes', async () => {
    // Arrange
    const { auth } = setup()
    const code = await start(auth)

    // Act
    const ctx = await auth.$context
    const rows = await ctx.store.findMany<Record<string, unknown>>('deviceCode')

    // Assert
    const stored = JSON.stringify(await ctx.adapter.findMany({ model: 'deviceCode' }))
    expect(rows).toHaveLength(1)
    expect(stored).not.toContain(code.device_code)
    expect(stored).not.toContain(code.user_code.replace('-', ''))
  })
})

describe('device authorization: options', () => {
  it.each([
    [{ clients: {} }, 'at least one client'],
    [{ clients: { 'bad id!': { name: 'X' } } }, 'client id'],
    [{ clients: { cli: { name: ' ' } } }, 'needs a name'],
    [{ verificationURI: 'http://example.com/device' }, 'verificationURI'],
    [{ verificationURI: '//evil.test/device' }, 'verificationURI'],
    [{ verificationURI: 'not a url' }, 'verificationURI'],
    [{ expiresIn: 30 }, 'expiresIn'],
    [{ interval: 0.5 }, 'interval'],
  ])('refuses %j at startup', (options, message) => {
    // Arrange, Act and Assert
    expect(() => setup(options)).toThrow(message)
  })

  it('takes an https or localhost page', async () => {
    // Arrange
    const { auth } = setup({ verificationURI: 'https://acme.test/activate' })

    // Act
    const code = await start(auth)

    // Assert
    expect(code.verification_uri).toBe('https://acme.test/activate')
    expect(() => setup({ verificationURI: 'http://localhost:3000/device' })).not.toThrow()
  })

  it('needs session.bearer on', async () => {
    // Arrange
    const { auth } = pluginAuth([
      deviceAuthorization({ clients: CLIENTS, verificationURI: '/device' }),
    ])

    // Act and Assert
    await expect(auth.$context).rejects.toThrow('session.bearer')
  })
})
