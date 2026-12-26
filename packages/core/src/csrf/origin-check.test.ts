import { describe, expect, it } from 'vitest'
import { fakeAdapter, TEST_SECRET } from '../../test/fixtures/fake-adapter'
import { createAuth } from '../create-auth'
import type { AuthContext } from '../services/context'
import { checkOrigin, type OriginCheckInput } from './origin-check'

async function contextFor(options: { baseURL?: string; trustedOrigins?: string[]; off?: boolean }) {
  const auth = createAuth({
    secret: TEST_SECRET,
    database: fakeAdapter(),
    ...(options.baseURL ? { baseURL: options.baseURL } : {}),
    ...(options.trustedOrigins ? { trustedOrigins: options.trustedOrigins } : {}),
    ...(options.off ? { advanced: { disableCSRFCheck: true } } : {}),
  })
  return auth.$context
}

function post(headers: Record<string, string>, withRequest = true): OriginCheckInput {
  const request = withRequest
    ? new Request('https://app.test/api/auth/sign-out', { method: 'POST', headers })
    : undefined
  return { method: 'POST', headers: new Headers(headers), request }
}

const code = (run: () => void): string | undefined => {
  try {
    run()
    return undefined
  } catch (error) {
    return (error as { code?: string }).code
  }
}

describe('checkOrigin', () => {
  let context: AuthContext

  it('allows the app origin and trusted origins', async () => {
    // Arrange
    context = await contextFor({
      baseURL: 'https://app.test',
      trustedOrigins: ['https://admin.test'],
    })

    // Act
    const own = code(() => checkOrigin(post({ origin: 'https://app.test' }), context))
    const trusted = code(() => checkOrigin(post({ origin: 'https://admin.test' }), context))
    const byReferer = code(() =>
      checkOrigin(post({ referer: 'https://app.test/settings' }), context),
    )

    // Assert
    expect([own, trusted, byReferer]).toEqual([undefined, undefined, undefined])
  })

  it('rejects a cross-site POST with INVALID_ORIGIN', async () => {
    // Arrange
    context = await contextFor({ baseURL: 'https://app.test' })

    // Act
    const evil = code(() =>
      checkOrigin(post({ origin: 'https://evil.test', cookie: 'a=b' }), context),
    )
    const opaque = code(() => checkOrigin(post({ origin: 'null' }), context))
    const lookAlike = code(() => checkOrigin(post({ origin: 'https://app.test.evil' }), context))

    // Assert
    expect([evil, opaque, lookAlike]).toEqual([
      'INVALID_ORIGIN',
      'INVALID_ORIGIN',
      'INVALID_ORIGIN',
    ])
  })

  it('rejects Origin: null or malformed Origin without falling back to Referer', async () => {
    // Arrange
    context = await contextFor({ baseURL: 'https://app.test' })

    // Act
    const nullWithReferer = code(() =>
      checkOrigin(post({ origin: 'null', referer: 'https://app.test/settings' }), context),
    )
    const malformedWithReferer = code(() =>
      checkOrigin(post({ origin: 'not-a-url', referer: 'https://app.test/settings' }), context),
    )

    // Assert
    expect(nullWithReferer).toBe('INVALID_ORIGIN')
    expect(malformedWithReferer).toBe('INVALID_ORIGIN')
  })

  it('treats a missing origin by how the call was made', async () => {
    // Arrange
    context = await contextFor({ baseURL: 'https://app.test' })

    // Act
    const serverCall = code(() => checkOrigin(post({ cookie: 'a=b' }, false), context))
    const sameOrigin = code(() =>
      checkOrigin(post({ cookie: 'a=b', 'sec-fetch-site': 'same-origin' }), context),
    )
    const noCookies = code(() => checkOrigin(post({}), context))
    const crossSite = code(() =>
      checkOrigin(post({ cookie: 'a=b', 'sec-fetch-site': 'cross-site' }), context),
    )
    const cookieOnly = code(() => checkOrigin(post({ cookie: 'a=b' }), context))

    // Assert
    expect(serverCall).toBeUndefined()
    expect(sameOrigin).toBeUndefined()
    expect(noCookies).toBeUndefined()
    expect(crossSite).toBe('INVALID_ORIGIN')
    expect(cookieOnly).toBe('INVALID_ORIGIN')
  })

  it('skips safe methods and an opted-out app', async () => {
    // Arrange
    context = await contextFor({ baseURL: 'https://app.test' })
    const off = await contextFor({ baseURL: 'https://app.test', off: true })
    const get = { ...post({ origin: 'https://evil.test' }), method: 'GET' as const }

    // Act
    const safe = code(() => checkOrigin(get, context))
    const disabled = code(() => checkOrigin(post({ origin: 'https://evil.test' }), off))

    // Assert
    expect(safe).toBeUndefined()
    expect(disabled).toBeUndefined()
  })

  it('uses the request origin, or the host header for server calls, without a baseURL', async () => {
    // Arrange
    context = await contextFor({})

    // Act
    const sameAsRequest = code(() => checkOrigin(post({ origin: 'https://app.test' }), context))
    const otherSite = code(() => checkOrigin(post({ origin: 'https://evil.test' }), context))
    const hostMatch = code(() =>
      checkOrigin(post({ origin: 'https://app.test', host: 'app.test' }, false), context),
    )

    // Assert
    expect(sameAsRequest).toBeUndefined()
    expect(otherSite).toBe('INVALID_ORIGIN')
    expect(hostMatch).toBeUndefined()
  })
})
