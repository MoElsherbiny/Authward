import { describe, expect, it } from 'vitest'
import type { AuthContext } from '../services/context'
import { authOrigin, authUrl, checkCallbackURL, withQuery } from './callback-url'

function urlContext(baseURL: string | undefined, request?: Request) {
  const context = { baseURL, basePath: '/api/auth', trustedOrigins: ['https://admin.app.test'] }
  return { context: context as unknown as AuthContext, request }
}

describe('checkCallbackURL', () => {
  const ctx = urlContext('https://app.test')

  it.each(['/dashboard', '/a?b=1#c', 'https://app.test/x', 'https://admin.app.test/y'])(
    'allows %s',
    (url) => {
      // Act
      const result = checkCallbackURL(ctx, url)

      // Assert
      expect(result).toBeDefined()
    },
  )

  it.each([
    '//evil.test',
    '/\\evil.test',
    '/.//evil.test',
    '/..//evil.test',
    '/%2e//evil.test',
    '/%2e%2e//evil.test',
    '/a/..//evil.test',
    '/./\\evil.test',
    'https://evil.test/x',
    'javascript:alert(1)',
    'blob:https://app.test/550e8400-e29b-41d4-a716-446655440000',
    'https://user:pass@app.test/x',
    'https://user@app.test/x',
    'dashboard',
    '/a\nb',
  ])('refuses %s', (url) => {
    // Act
    const run = () => checkCallbackURL(ctx, url)

    // Assert
    expect(run).toThrow(expect.objectContaining({ code: 'INVALID_CALLBACK_URL' }))
  })

  it('guards request.url with trustedRequestOrigin when baseURL is unset', () => {
    // Arrange
    const forged = urlContext(undefined, new Request('https://attacker.test/api/auth/sign-in'))
    const local = urlContext(undefined, new Request('http://localhost:3000/api/auth/sign-in'))

    // Act & Assert
    expect(() => checkCallbackURL(forged, 'https://attacker.test/steal')).toThrow(
      expect.objectContaining({ code: 'INVALID_CALLBACK_URL' }),
    )
    expect(checkCallbackURL(local, 'http://localhost:3000/dashboard')).toBe(
      'http://localhost:3000/dashboard',
    )
  })

  it('returns undefined when no URL is given', () => {
    // Act
    const result = checkCallbackURL(ctx, '')

    // Assert
    expect(result).toBeUndefined()
  })
})

describe('auth links', () => {
  it.each([
    'https://admin.app.test/api/auth/x',
    'http://localhost:3000/api/auth/x',
    'http://127.0.0.1:8787/api/auth/x',
    'http://app.localhost/api/auth/x',
  ])('builds links from a trusted request origin when baseURL is not set: %s', (requestUrl) => {
    // Arrange
    const ctx = urlContext(undefined, new Request(requestUrl))

    // Act
    const url = authUrl(ctx, '/verify-email', { token: 'abc', callbackURL: undefined })

    // Assert
    expect(url).toBe(`${new URL(requestUrl).origin}/api/auth/verify-email?token=abc`)
  })

  it('refuses a forged Host when baseURL is not set, so reset links cannot point elsewhere', () => {
    // Arrange
    const ctx = urlContext(undefined, new Request('https://attacker.test/api/auth/x'))

    // Act
    const run = () => authUrl(ctx, '/reset-password', { token: 'abc' })

    // Assert
    expect(run).toThrow(expect.objectContaining({ code: 'BAD_REQUEST' }))
  })

  it('needs a baseURL or a request', () => {
    // Act
    const run = () => authOrigin(urlContext(undefined))

    // Assert
    expect(run).toThrow(expect.objectContaining({ code: 'BAD_REQUEST' }))
  })

  it('adds query parameters and keeps a path relative', () => {
    // Act
    const relative = withQuery('/done?x=1', { token: 't' })
    const absolute = withQuery('https://app.test/done', { error: 'E' })

    // Assert
    expect(relative).toBe('/done?x=1&token=t')
    expect(absolute).toBe('https://app.test/done?error=E')
  })
})
