import { describe, expect, it } from 'vitest'
import { isPublicHttpsUrl } from './public-url'

describe('isPublicHttpsUrl', () => {
  it.each([
    'https://hooks.example.com/path?x=1',
    'https://EXAMPLE.com',
    'https://example.com:443/',
    'https://xn--bcher-kva.example',
  ])('accepts %s', (url) => {
    // Act
    const allowed = isPublicHttpsUrl(url)

    // Assert
    expect(allowed).toBe(true)
  })

  it.each([
    ['plain http', 'http://example.com'],
    ['another port', 'https://example.com:8443'],
    ['a user name', 'https://admin@example.com'],
    ['a password', 'https://:secret@example.com'],
    ['an IPv4 address', 'https://93.184.215.14'],
    ['an IPv4 address as one number', 'https://2130706433'],
    ['an IPv6 address', 'https://[2606:4700::1]'],
    ['localhost', 'https://localhost'],
    ['a name under localhost', 'https://app.localhost'],
    ['a cloud metadata name', 'https://metadata.google.internal'],
    ['a name without a dot', 'https://intranet'],
    ['a trailing dot', 'https://example.com.'],
    ['text', 'not a url'],
    ['nothing', undefined],
  ])('refuses %s', (_label, url) => {
    // Act
    const allowed = isPublicHttpsUrl(url)

    // Assert
    expect(allowed).toBe(false)
  })

  it.each([
    ['https://example.com', true],
    ['https://api.example.com', true],
    ['https://evilexample.com', false],
    ['https://example.com.evil.test', false],
  ])('holds %s to a host list', (url, expected) => {
    // Act
    const allowed = isPublicHttpsUrl(url, ['example.com'])

    // Assert
    expect(allowed).toBe(expected)
  })

  it('allows nothing with an empty host list', () => {
    // Act
    const allowed = isPublicHttpsUrl('https://example.com', [])

    // Assert
    expect(allowed).toBe(false)
  })
})
