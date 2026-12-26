import { describe, expect, it } from 'vitest'
import { AuthwardError } from '../domain/errors'
import { errorResponse, jsonResponse, mergeHeaders, toAuthwardError, toResponse } from './response'

describe('responses', () => {
  it('sends JSON that is never cached or sniffed', async () => {
    // Act
    const response = jsonResponse({ a: 1 })

    // Assert
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    expect(response.headers.get('content-type')).toContain('application/json')
    expect(await response.json()).toEqual({ a: 1 })
  })

  it('keeps every Set-Cookie header when merging', () => {
    // Arrange
    const source = new Headers()
    source.append('set-cookie', 'a=1')
    source.append('set-cookie', 'b=2')
    source.set('x-one', '1')

    // Act
    const merged = mergeHeaders(new Headers(), source)

    // Assert
    expect(merged.getSetCookie()).toEqual(['a=1', 'b=2'])
    expect(merged.get('x-one')).toBe('1')
  })

  it('turns a redirect result into a redirect response', () => {
    // Act
    const response = toResponse(
      { kind: 'redirect', url: 'https://app.test/next', status: 303 },
      new Headers(),
    )

    // Assert
    expect(response.status).toBe(303)
    expect(response.headers.get('location')).toBe('https://app.test/next')
  })

  it('passes a Response result through with extra headers and default security headers', () => {
    // Arrange
    const headers = new Headers({ 'x-extra': 'yes' })

    // Act
    const response = toResponse(new Response('hi', { status: 201 }), headers)

    // Assert
    expect(response.status).toBe(201)
    expect(response.headers.get('x-extra')).toBe('yes')
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    expect(response.headers.get('content-security-policy')).toBe(
      "default-src 'none'; frame-ancestors 'none'",
    )
    expect(response.headers.get('referrer-policy')).toBe('no-referrer')
    expect(response.headers.get('x-frame-options')).toBe('DENY')
  })

  it('preserves explicit cache-control and CSP headers on a Response result', () => {
    // Arrange
    const raw = new Response('{}', {
      headers: {
        'cache-control': 'public, max-age=3600',
        'content-security-policy': "default-src 'self'",
      },
    })

    // Act
    const response = toResponse(raw, new Headers())

    // Assert
    expect(response.headers.get('cache-control')).toBe('public, max-age=3600')
    expect(response.headers.get('content-security-policy')).toBe("default-src 'self'")
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
  })

  it('sends a null body as JSON null', async () => {
    // Act
    const response = toResponse(undefined, new Headers())

    // Assert
    expect(await response.json()).toBeNull()
  })

  it('hides the cause of unknown errors', async () => {
    // Arrange
    const error = toAuthwardError(new Error('database password is hunter2'))

    // Act
    const response = errorResponse(error)

    // Assert
    expect(response.status).toBe(500)
    expect(JSON.stringify(await response.json())).not.toContain('hunter2')
  })

  it('keeps an AuthwardError as it is', () => {
    // Arrange
    const error = new AuthwardError('NOT_FOUND')

    // Act
    const same = toAuthwardError(error)

    // Assert
    expect(same).toBe(error)
  })
})
