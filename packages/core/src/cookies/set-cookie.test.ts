import { describe, expect, it } from 'vitest'
import { forEachSetCookie, parseSetCookie } from './set-cookie'

describe('parseSetCookie', () => {
  it('reads a session cookie with every attribute', () => {
    // Arrange
    const line =
      '__Secure-authward.session_token=abc%2Edef; Path=/; Domain=example.com; Max-Age=600; HttpOnly; Secure; SameSite=Lax; Partitioned'

    // Act
    const parsed = parseSetCookie(line)

    // Assert
    expect(parsed).toEqual({
      name: '__Secure-authward.session_token',
      value: 'abc.def',
      options: {
        path: '/',
        domain: 'example.com',
        maxAge: 600,
        httpOnly: true,
        secure: true,
        sameSite: 'lax',
        partitioned: true,
      },
    })
  })

  it.each(['=value; Path=/', 'no-equals-sign', ''])('skips the broken line %j', (line) => {
    // Arrange, Act, Assert
    expect(parseSetCookie(line)).toBeNull()
  })

  it('keeps a value that is not URL-encoded and ignores bad attributes', () => {
    // Arrange, Act
    const parsed = parseSetCookie('a=100%; Max-Age=soon; Expires=never; SameSite=sideways')

    // Assert
    expect(parsed).toEqual({ name: 'a', value: '100%', options: {} })
  })

  it('reads a deletion', () => {
    // Arrange, Act
    const parsed = parseSetCookie('a=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT')

    // Assert
    expect(parsed?.options.maxAge).toBe(0)
    expect(parsed?.options.expires?.getTime()).toBe(0)
  })
})

describe('forEachSetCookie', () => {
  it('passes every cookie a response sets', () => {
    // Arrange
    const headers = new Headers()
    headers.append('set-cookie', 'a=1; Path=/')
    headers.append('set-cookie', 'b=2; Path=/; HttpOnly')
    const seen: string[] = []

    // Act
    forEachSetCookie(new Response(null, { headers }), (name, value) =>
      seen.push(`${name}=${value}`),
    )

    // Assert
    expect(seen).toEqual(['a=1', 'b=2'])
  })
})
