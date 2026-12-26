import { describe, expect, it } from 'vitest'
import { authPageNeedsSession, defaultAuthPages, resolveAuthPage } from '../src'

describe('resolveAuthPage', () => {
  it('shows sign-in at the base path and reads the page from the address', () => {
    // Act
    const base = resolveAuthPage('/auth', null)
    const signUp = resolveAuthPage('/auth/sign-up', null)
    const segments = resolveAuthPage(['forgot-password'], null)
    // Assert
    expect(base?.page).toBe('sign-in')
    expect(signUp?.page).toBe('sign-up')
    expect(segments?.page).toBe('forgot-password')
  })

  it.each([
    ['/auth/nope'],
    ['/auth/sign-in/extra'],
    ['/other/sign-in'],
    ['/auth/magic-link'],
    ['/auth/__proto__'],
    ['/auth/constructor'],
  ])('returns null for %s so the app answers not found', (path) => {
    // Act
    const route = resolveAuthPage(path, null)
    // Assert
    expect(route).toBeNull()
  })

  it('serves only the pages you list', () => {
    // Arrange
    const options = { pages: ['sign-in', 'magic-link'] as const }
    // Act
    const magic = resolveAuthPage('/auth/magic-link', null, options)
    const signUp = resolveAuthPage('/auth/sign-up', null, options)
    // Assert
    expect(magic?.page).toBe('magic-link')
    expect(signUp).toBeNull()
    expect(magic?.links).toEqual({ signIn: '/auth/sign-in' })
  })

  it.each([
    ['/'],
    ['auth'],
    ['/auth/'],
    ['//evil.com'],
    ['/auth/../admin'],
    ['/auth?x=1'],
    ['/a b'],
  ])('throws on the unsafe base path %s', (basePath) => {
    // Act
    const run = (): unknown => resolveAuthPage('/x', null, { basePath })
    // Assert
    expect(run).toThrow('Invalid option "basePath"')
  })

  it.each([
    ['//evil.com', '/'],
    ['/\\evil.com', '/'],
    ['javascript:alert(1)', '/'],
    ['https://evil.com/x', '/'],
    ['/dashboard?tab=2', '/dashboard?tab=2'],
    ['https://app.example.com/x', 'https://app.example.com/x'],
    ['/auth/sign-in', '/'],
    ['/auth', '/'],
    ['/auth?next=/auth', '/'],
    ['/auth/sign-up#x', '/'],
    ['/auth/account', '/auth/account'],
    ['/auth/organization?tab=members', '/auth/organization?tab=members'],
    ['/authors', '/authors'],
  ])('turns ?next=%s into %s', (next, expected) => {
    // Act
    const route = resolveAuthPage(
      '/auth/sign-in',
      { next },
      {
        allowedOrigins: ['https://app.example.com'],
      },
    )
    // Assert
    expect(route?.next).toBe(expected)
  })

  it('falls back to a safe home and never an unsafe one', () => {
    // Act
    const custom = resolveAuthPage('/auth', null, { home: '/app' })
    const unsafe = resolveAuthPage('/auth', null, { home: '//evil.com' })
    // Assert
    expect(custom?.next).toBe('/app')
    expect(unsafe?.next).toBe('/')
  })

  it('keeps ?next= on the links between pages', () => {
    // Act
    const route = resolveAuthPage('/login/sign-in', 'next=%2Fbilling', { basePath: '/login' })
    // Assert
    expect(route?.links).toEqual({
      signIn: '/login/sign-in?next=%2Fbilling',
      signUp: '/login/sign-up?next=%2Fbilling',
      forgotPassword: '/login/forgot-password?next=%2Fbilling',
      resetPassword: '/login/reset-password?next=%2Fbilling',
      verifyEmail: '/login/verify-email?next=%2Fbilling',
    })
    expect(route?.returnURL).toBe('/login/two-factor?next=%2Fbilling')
  })

  it('reads the token, invitation id and email, dropping ones that are too long or wrong', () => {
    // Arrange
    const good = new URLSearchParams({ token: 'abc123', id: 'inv_1', email: 'sam@example.com' })
    const bad = { token: 'x'.repeat(513), id: 'y'.repeat(129), email: 'not-an-email' }
    const options = { pages: ['reset-password', 'accept-invitation'] as const }
    // Act
    const ok = resolveAuthPage('/auth/reset-password', good, options)
    const dropped = resolveAuthPage('/auth/accept-invitation', bad, options)
    // Assert
    expect([ok?.token, ok?.invitationId, ok?.email]).toEqual(['abc123', 'inv_1', 'sam@example.com'])
    expect([dropped?.token, dropped?.invitationId, dropped?.email]).toEqual([null, null, null])
  })

  it('takes the first value when a framework gives an array', () => {
    // Act
    const route = resolveAuthPage(['sign-in'], { next: ['/one', '/two'] })
    // Assert
    expect(route?.next).toBe('/one')
  })

  it('points pages that need a session at sign-in and back', () => {
    // Act
    const route = resolveAuthPage('/auth/account', null)
    // Assert
    expect(route?.signInHref).toBe('/auth/sign-in?next=%2Fauth%2Faccount')
    expect(authPageNeedsSession('account')).toBe(true)
    expect(authPageNeedsSession('organization')).toBe(true)
    expect(authPageNeedsSession('sign-in')).toBe(false)
  })

  it('serves the core pages by default', () => {
    // Assert
    expect(defaultAuthPages).toEqual([
      'sign-in',
      'sign-up',
      'forgot-password',
      'reset-password',
      'verify-email',
      'two-factor',
      'account',
    ])
  })
})
