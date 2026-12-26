import { describe, expect, it } from 'vitest'
import { fakeAdapter } from '../../test/fixtures/fake-adapter'
import { AuthwardError } from '../domain/errors'
import type { OAuthProvider } from '../oauth/types'
import type { AuthOptions } from './types'
import { resolveSocialSettings } from './validate-social'

const provider = (over: Partial<OAuthProvider> = {}): OAuthProvider => ({
  id: 'acme',
  name: 'Acme',
  clientId: 'id',
  defaultScopes: [],
  endpoints: { authorization: 'https://acme.example/a', token: 'https://acme.example/t' },
  getProfile: async () => ({
    id: '1',
    email: undefined,
    emailVerified: false,
    name: undefined,
    image: undefined,
    raw: {},
  }),
  ...over,
})

const opts = (extra: Partial<AuthOptions>): AuthOptions => ({ database: fakeAdapter(), ...extra })

function messageFor(run: () => unknown): string {
  try {
    run()
  } catch (error) {
    expect(error).toBeInstanceOf(AuthwardError)
    return (error as AuthwardError).message
  }
  throw new Error('Expected the providers to be rejected.')
}

describe('resolveSocialSettings', () => {
  it('fills in linking defaults and takes providers from options and plugins', () => {
    // Arrange
    const plugin = { id: 'extra', socialProviders: [provider({ id: 'other' })] }

    // Act
    const resolved = resolveSocialSettings(opts({ socialProviders: [provider()] }), [plugin])

    // Assert
    expect([...resolved.socialProviders.keys()]).toEqual(['acme', 'other'])
    expect(resolved.accountLinking).toEqual({
      enabled: true,
      trustedProviders: [],
      allowDifferentEmails: false,
    })
    expect(typeof resolved.fetch).toBe('function')
  })

  it.each([
    [provider({ id: 'Bad Id' }), 'lower-case'],
    [provider({ id: 'credential' }), 'passwords'],
    [provider({ clientId: ' ' }), 'client id'],
    [provider({ getProfile: undefined as never }), 'getProfile'],
    [null as never, 'provider object'],
  ])('rejects a bad provider (%#)', (bad, hint) => {
    // Arrange
    const options = opts({ socialProviders: [bad] })

    // Act
    const message = messageFor(() => resolveSocialSettings(options, []))

    // Assert
    expect(message).toContain(hint)
  })

  it('rejects the same provider id twice', () => {
    // Arrange
    const options = opts({ socialProviders: [provider(), provider()] })

    // Act
    const message = messageFor(() => resolveSocialSettings(options, []))

    // Assert
    expect(message).toContain('used twice')
  })

  it('rejects a fetch that is not a function', () => {
    // Arrange
    const options = opts({ advanced: { fetch: 'nope' as never } })

    // Act
    const message = messageFor(() => resolveSocialSettings(options, []))

    // Assert
    expect(message).toContain('fetch')
  })
})
