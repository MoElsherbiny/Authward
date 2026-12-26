import { describe, expect, it } from 'vitest'
import { parseCookies, serializeCookie } from './cookie-header'

describe('parseCookies', () => {
  it('reads every cookie and keeps the first of two with the same name', () => {
    // Arrange
    const header = 'a=1; b=two%20words; a=ignored; c="quoted"'

    // Act
    const cookies = parseCookies(header)

    // Assert
    expect(Object.fromEntries(cookies)).toEqual({ a: '1', b: 'two words', c: 'quoted' })
  })

  it('skips broken parts and keeps a value it cannot decode as it is', () => {
    // Arrange
    const header = 'novalue; =nokey; bad=%E0%A4%A'

    // Act
    const cookies = parseCookies(header)

    // Assert
    expect(Object.fromEntries(cookies)).toEqual({ bad: '%E0%A4%A' })
  })

  it('gives an empty map with no header', () => {
    expect(parseCookies(null).size).toBe(0)
    expect(parseCookies(undefined).size).toBe(0)
  })
})

describe('serializeCookie', () => {
  it('writes every attribute', () => {
    // Act
    const header = serializeCookie('s', 'a b', {
      maxAge: 60.7,
      domain: 'example.com',
      path: '/x',
      secure: true,
      httpOnly: true,
      sameSite: 'Lax',
    })

    // Assert
    expect(header).toBe(
      's=a%20b; Max-Age=60; Domain=example.com; Path=/x; Secure; HttpOnly; SameSite=Lax',
    )
  })

  it('defaults the path to / and never writes a negative Max-Age', () => {
    expect(serializeCookie('s', '', { maxAge: -5 })).toBe('s=; Max-Age=0; Path=/')
  })

  it('refuses a name that could break the header', () => {
    expect(() => serializeCookie('bad name;', 'x')).toThrow(TypeError)
  })
})
