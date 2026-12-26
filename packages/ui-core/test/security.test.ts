import { describe, expect, it } from 'vitest'
import { describeDevice, linkedAccountsFlow, passkeysFlow, sessionsFlow } from '../src'
import { fail, fakeClient, ok } from './fake-client'

const chromeMac =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 Chrome/130 Safari/537.36'

describe('sessionsFlow', () => {
  it('lists devices with this one first and readable names', async () => {
    // Arrange
    const client = fakeClient()
    client.reply(
      '/list-sessions',
      ok([
        { id: 's1', userAgent: 'curl/8', ipAddress: '1.2.3.4', createdAt: 'nope' },
        { id: 's2', userAgent: chromeMac, updatedAt: '2026-12-22T10:00:00Z' },
      ]),
    )
    const flow = sessionsFlow(client, { currentSessionId: 's2' })
    // Act
    await flow.load()
    // Assert
    const [first, second] = flow.get().items
    expect(first).toMatchObject({
      id: 's2',
      current: true,
      device: { browser: 'Chrome', os: 'macOS' },
    })
    expect(first?.lastActiveAt?.toISOString()).toBe('2026-12-22T10:00:00.000Z')
    expect(second).toMatchObject({
      id: 's1',
      current: false,
      createdAt: null,
      ipAddress: '1.2.3.4',
    })
    expect(second?.device).toEqual({ browser: null, os: null, mobile: false })
  })

  it('refuses to revoke this device and revokes another', async () => {
    // Arrange
    const client = fakeClient()
    const flow = sessionsFlow(client, { currentSessionId: 'me' })
    // Act
    await flow.revoke('me')
    const refused = flow.get().error?.message
    await flow.revoke('other')
    // Assert
    expect(refused).toBe('errors.currentSession')
    expect(client.requests[0]).toMatchObject({
      path: '/revoke-session',
      body: { sessionId: 'other' },
    })
    expect(flow.get().notice).toBe('notices.sessionRevoked')
    expect(client.requests[1]?.path).toBe('/list-sessions')
  })

  it('signs out other devices and shows load and action failures', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/revoke-other-sessions', fail('UNAUTHORIZED', 401))
    client.reply('/list-sessions', fail('NETWORK_ERROR', 0))
    const flow = sessionsFlow(client)
    // Act
    await flow.revokeOthers()
    const actionError = flow.get().error?.message
    await flow.load()
    // Assert
    expect(actionError).toBe('errors.signInAgain')
    expect(flow.get().status).toBe('error')
    expect(flow.get().error?.message).toBe('errors.network')
  })

  it('refuses a second action while one runs and survives a throw', async () => {
    // Arrange
    const client = fakeClient()
    let release = (): void => undefined
    client.reply(
      '/revoke-session',
      () =>
        new Promise((resolve) => {
          release = () => resolve(ok({}))
        }),
    )
    client.reply('/revoke-session', () => Promise.reject(new Error('boom')))
    const flow = sessionsFlow(client)
    // Act
    const first = flow.revoke('a')
    const second = await flow.revoke('b')
    release()
    await first
    const thrown = await flow.revoke('c')
    // Assert
    expect(second).toBe(false)
    expect(thrown).toBe(false)
    expect(flow.get().error?.code).toBe('UNEXPECTED')
    expect(flow.get().pending).toBeNull()
  })
})

describe('describeDevice', () => {
  it('names common browsers and never echoes the agent', () => {
    expect(describeDevice('Mozilla/5.0 (iPhone) Version/17 Mobile Safari/604')).toEqual({
      browser: 'Safari',
      os: 'iOS',
      mobile: true,
    })
    expect(describeDevice('Mozilla/5.0 (Windows NT 10.0) Chrome/130 Edg/130').browser).toBe('Edge')
    expect(describeDevice('<script>alert(1)</script>')).toEqual({
      browser: null,
      os: null,
      mobile: false,
    })
    expect(describeDevice(null).browser).toBeNull()
  })
})

describe('linkedAccountsFlow', () => {
  it('refuses to remove the last sign-in method', async () => {
    // Arrange
    const client = fakeClient()
    const only = { id: 'a1', providerId: 'credential', accountId: 'u1' }
    client.reply('/list-accounts', ok([only]))
    const flow = linkedAccountsFlow(client)
    await flow.load()
    // Act
    await flow.unlink(only)
    // Assert
    expect(flow.get().error?.message).toBe('errors.lastSignInMethod')
    expect(client.requests).toHaveLength(1)
  })

  it('removes one of several methods', async () => {
    // Arrange
    const client = fakeClient()
    const google = { id: 'a2', providerId: 'google', accountId: 'g1' }
    client.reply(
      '/list-accounts',
      ok([{ id: 'a1', providerId: 'credential', accountId: 'u1' }, google]),
    )
    const flow = linkedAccountsFlow(client)
    await flow.load()
    // Act
    await flow.unlink(google)
    // Assert
    expect(client.requests[1]).toMatchObject({
      path: '/unlink-account',
      body: { providerId: 'google', accountId: 'g1' },
    })
    expect(flow.get().notice).toBe('notices.accountUnlinked')
  })

  it('returns only an https provider address and checks the provider id', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/link-social', ok({ url: 'https://accounts.example/authorize?x=1' }))
    client.reply('/link-social', ok({ url: ['javascript', 'alert(1)'].join(':') }))
    const flow = linkedAccountsFlow(client, { callbackURL: '/settings' })
    // Act
    const good = await flow.link('github')
    const bad = await flow.link('github')
    const invalid = await flow.link('../evil')
    // Assert
    expect(good).toBe('https://accounts.example/authorize?x=1')
    expect(bad).toBeNull()
    expect(invalid).toBeNull()
    expect(client.requests[0]?.body).toEqual({
      provider: 'github',
      callbackURL: '/settings',
      errorCallbackURL: '/settings',
      disableRedirect: true,
    })
    expect(client.requests).toHaveLength(2)
  })
})

describe('passkeysFlow', () => {
  it('adds with the browser prompt, then renames and removes', async () => {
    // Arrange
    const client = fakeClient()
    const names: unknown[] = []
    const flow = passkeysFlow(client, {
      register: async (options) => {
        names.push(options)
        return ok({ id: 'p1' })
      },
    })
    // Act
    await flow.add(' Laptop ')
    await flow.add()
    await flow.rename('p1', ' Work laptop ')
    await flow.remove('p1')
    // Assert
    expect(names).toEqual([{ name: 'Laptop' }, {}])
    const posts = client.requests.filter((request) => request.method === 'POST')
    expect(posts.map((request) => [request.path, request.body])).toEqual([
      ['/passkey/update-passkey', { id: 'p1', name: 'Work laptop' }],
      ['/passkey/delete-passkey', { id: 'p1' }],
    ])
    expect(flow.get().notice).toBe('notices.passkeyRemoved')
  })

  it('checks names, a missing prompt and a cancelled prompt', async () => {
    // Arrange
    const client = fakeClient()
    const bare = passkeysFlow(client)
    const cancelled = passkeysFlow(client, {
      register: async () => fail('PASSKEY_PROMPT_FAILED', 0),
    })
    // Act
    await bare.add()
    const missing = bare.get().error?.message
    await bare.add('x'.repeat(101))
    const tooLong = bare.get().error?.message
    await bare.rename('p1', '  ')
    const blank = bare.get().error?.message
    await cancelled.add('Phone')
    // Assert
    expect([missing, tooLong, blank]).toEqual([
      'errors.unavailable',
      'fields.nameTooLong',
      'fields.required',
    ])
    expect(cancelled.get().error?.message).toBe('errors.passkeyPrompt')
    expect(client.requests).toHaveLength(0)
  })
})
