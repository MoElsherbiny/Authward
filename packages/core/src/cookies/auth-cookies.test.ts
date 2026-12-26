import { describe, expect, it } from 'vitest'
import { getAuthCookies, useSecureCookies } from './auth-cookies'

const base = {
  prefix: 'authward',
  secure: undefined,
  domain: undefined,
  sameSite: 'Lax',
  partitioned: false,
} as const

describe('useSecureCookies', () => {
  it('follows the option, then the base URL, then the request', () => {
    const plain = new Request('http://localhost:3000/x')
    expect(useSecureCookies({ ...base, secure: false }, 'https://a.test', undefined)).toBe(false)
    expect(useSecureCookies(base, 'http://localhost:3000', undefined)).toBe(false)
    expect(useSecureCookies(base, 'https://a.test', plain)).toBe(true)
    expect(useSecureCookies(base, undefined, plain)).toBe(false)
    expect(useSecureCookies(base, undefined, undefined)).toBe(true)
  })
})

describe('getAuthCookies', () => {
  it('uses the __Host- prefix and strict defaults on HTTPS', () => {
    // Act
    const cookies = getAuthCookies(base, 'https://app.test', undefined)

    // Assert
    expect(cookies.sessionToken.name).toBe('__Host-authward.session_token')
    expect(cookies.sessionData.name).toBe('__Host-authward.session_data')
    expect(cookies.sessionToken.attributes).toEqual({
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
      path: '/',
    })
  })

  it('drops the prefix on plain HTTP and adds a shared domain when set', () => {
    // Act
    const cookies = getAuthCookies(
      { ...base, prefix: 'app', domain: 'example.com' },
      'http://localhost:3000',
      undefined,
    )

    // Assert
    expect(cookies.sessionToken.name).toBe('app.session_token')
    expect(cookies.sessionToken.attributes.secure).toBe(false)
    expect(cookies.sessionToken.attributes.domain).toBe('example.com')
  })

  it('uses __Secure- for cookies shared across subdomains, since __Host- forbids a Domain', () => {
    // Act
    const cookies = getAuthCookies(
      { ...base, prefix: 'app', domain: 'example.com' },
      'https://app.example.com',
      undefined,
    )

    // Assert
    expect(cookies.sessionToken.name).toBe('__Secure-app.session_token')
  })
})
