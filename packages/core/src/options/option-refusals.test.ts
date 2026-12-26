import { describe, expect, it } from 'vitest'
import { fakeAdapter, TEST_SECRET } from '../../test/fixtures/fake-adapter'
import { fakeStorage } from '../../test/fixtures/fake-storage'
import type { AuthOptions } from './types'
import { resolveOptions } from './validate'

const provider = {
  id: 'acme',
  name: 'Acme',
  clientId: 'id',
  defaultScopes: [],
  endpoints: { authorization: 'https://acme.example/a', token: 'https://acme.example/t' },
  getProfile: async () => {
    throw new Error('not called')
  },
}
const base = { secret: TEST_SECRET, database: fakeAdapter(), baseURL: 'https://app.example' }
const resolve = (extra: object) => resolveOptions({ ...base, ...extra } as AuthOptions, [])

function refusal(run: () => unknown): { code: string; message: string } {
  try {
    run()
  } catch (error) {
    return error as { code: string; message: string }
  }
  throw new Error('Expected the options to be refused.')
}

describe('options that must be refused at start-up', () => {
  it.each<[string, object]>([
    ['session.maxLifetime', { session: { expiresIn: 7200, updateAge: 60, maxLifetime: 3600 } }],
    ['session.initialFields', { session: { initialFields: {} } }],
    ['session.extend', { session: { extend: 'yes' } }],
    ['advanced.cookies.sameSite', { advanced: { cookies: { sameSite: 'toString' } } }],
    ['advanced.cookies', { advanced: { useSecureCookies: false, cookies: { sameSite: 'none' } } }],
    ['advanced.cookies', { advanced: { useSecureCookies: false, cookies: { partitioned: true } } }],
    ['advanced.trustedProxies', { advanced: { trustedProxies: 0 } }],
    ['advanced.trustedProxies', { advanced: { trustedProxies: 1.5 } }],
    ['advanced.trustedProxies', { advanced: { trustedProxies: 21 } }],
    ['advanced.trustedProxies[1]', { advanced: { trustedProxies: ['10.0.0.0/8', '10.0.0.0/33'] } }],
    ['advanced.requestIdHeader', { advanced: { requestIdHeader: 'x id' } }],
    ['logger.format', { logger: { format: 'xml' } }],
    ['onEvent', { onEvent: 'log' }],
    ['plugins[0]', { plugins: [null] }],
    ['plugins[0]', { plugins: [{ id: '' }] }],
    ['rateLimit.storage', { rateLimit: { storage: 'disk' } }],
    ['rateLimit.storage', { rateLimit: { storage: 'secondary-storage' } }],
    ['rateLimit.store', { rateLimit: { store: {} } }],
    ['rateLimit.withoutIp', { rateLimit: { withoutIp: 'allow' } }],
    ['rateLimit.window and rateLimit.max', { rateLimit: { max: 0 } }],
    ['rateLimit.customRules["sign-in"]', { rateLimit: { customRules: { 'sign-in': false } } }],
    ['rateLimit.customRules["/x"]', { rateLimit: { customRules: { '/x': null } } }],
    ['socialProviders[0].pkce', { socialProviders: [{ ...provider, pkce: false }] }],
    ['oauthProxy.previewOrigins', { oauthProxy: { previewOrigins: 'https://x.example' } }],
  ])('names %s for %j', (option, extra) => {
    // Act
    const error = refusal(() => resolve(extra))

    // Assert
    expect(error.code).toBe('INVALID_OPTIONS')
    expect(error.message).toContain(`"${option}"`)
  })

  it.each([undefined, null, 'options'])('refuses %j instead of an options object', (options) => {
    // Act
    const error = refusal(() => resolveOptions(options as never, []))

    // Assert
    expect(error).toMatchObject({ code: 'INVALID_OPTIONS' })
  })

  it('refuses to count in a storage that cannot count atomically', () => {
    // Arrange
    const rateLimit = { storage: 'secondary-storage' }

    // Act
    const error = refusal(() =>
      resolve({ rateLimit, secondaryStorage: fakeStorage(Date.now, { atomic: false }) }),
    )

    // Assert
    expect(error.message).toContain('increment()')
  })
})

describe('options that must be accepted', () => {
  it('counts in a storage that is atomic', () => {
    // Act
    const resolved = resolve({
      rateLimit: { storage: 'secondary-storage' },
      secondaryStorage: fakeStorage(),
    })

    // Assert
    expect(resolved.rateLimit.storage).toBe('secondary-storage')
  })

  it('takes proxies as a count or as ranges', () => {
    // Act
    const count = resolve({ advanced: { trustedProxies: 20 } })
    const ranges = resolve({ advanced: { trustedProxies: ['10.0.0.0/8', '::1'] } })

    // Assert
    expect(count.trustedProxies).toBe(20)
    expect(ranges.trustedProxies).toEqual(['10.0.0.0/8', '::1'])
  })

  it('lets a provider go without PKCE when it has a client secret', () => {
    // Act
    const resolved = resolve({
      socialProviders: [{ ...provider, pkce: false, clientSecret: 'secret' }],
    })

    // Assert
    expect(resolved.socialProviders.has('acme')).toBe(true)
  })
})
