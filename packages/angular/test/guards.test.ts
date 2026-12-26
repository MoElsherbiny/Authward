import { TestBed } from '@angular/core/testing'
import { provideRouter, Router, UrlSegment, type UrlTree } from '@angular/router'
import { afterEach, describe, expect, it } from 'vitest'
import { provideAuthward, requireGuest, requireSession } from '../src'
import { type FakeMode, fakeClient } from './fake'

function setup(mode: FakeMode): void {
  TestBed.configureTestingModule({
    providers: [provideRouter([]), provideAuthward({ client: fakeClient(mode) })],
  })
}

async function run(guard: (...args: never[]) => unknown, second: unknown): Promise<unknown> {
  return TestBed.runInInjectionContext(() =>
    (guard as (a: unknown, b: unknown) => unknown)({}, second),
  )
}

function serialize(result: unknown): string {
  return TestBed.inject(Router).serializeUrl(result as UrlTree)
}

afterEach(() => TestBed.resetTestingModule())

describe('requireSession', () => {
  it('lets a signed-in user through', async () => {
    // Arrange
    setup('signed-in')
    // Act
    const result = await run(requireSession(), { url: '/account' })
    // Assert
    expect(result).toBe(true)
  })

  it.each(['signed-out', 'down'] as const)(
    'sends %s visitors to sign in with the page they asked for',
    async (mode) => {
      // Arrange
      setup(mode)
      // Act
      const result = await run(requireSession(), { url: '/account?tab=keys' })
      // Assert
      expect(serialize(result)).toBe('/sign-in?redirectTo=%2Faccount%3Ftab%3Dkeys')
    },
  )

  it('works as canMatch with URL segments', async () => {
    // Arrange
    setup('signed-out')
    const segments = [new UrlSegment('admin', {}), new UrlSegment('users', {})]
    // Act
    const result = await run(requireSession({ redirectTo: '/login' }), segments)
    // Assert
    expect(serialize(result)).toBe('/login?redirectTo=%2Fadmin%2Fusers')
  })

  it('refuses a redirect that leaves the app', () => {
    // Arrange, Act, Assert
    expect(() => requireSession({ redirectTo: '//evil.example' })).toThrow(/inside the app/)
    expect(() => requireGuest({ redirectTo: 'https://evil.example' })).toThrow(/inside the app/)
  })
})

describe('requireGuest', () => {
  it('sends a signed-in user home and lets visitors through', async () => {
    // Arrange
    setup('signed-in')
    // Act
    const signedIn = await run(requireGuest(), { url: '/sign-in' })
    TestBed.resetTestingModule()
    setup('signed-out')
    const visitor = await run(requireGuest(), { url: '/sign-in' })
    // Assert
    expect(serialize(signedIn)).toBe('/')
    expect(visitor).toBe(true)
  })
})

describe('provideAuthward', () => {
  it('refuses settings that would send people or cookies elsewhere', () => {
    // Arrange
    const client = fakeClient('signed-out')
    // Act, Assert
    expect(() => provideAuthward({ client, signInPath: '//evil.example' })).toThrow(
      /inside the app/,
    )
    expect(() => provideAuthward({ client, credentialOrigins: ['javascript:alert(1)'] })).toThrow(
      /http/,
    )
  })
})
