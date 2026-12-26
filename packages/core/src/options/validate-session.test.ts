import { describe, expect, it } from 'vitest'
import { fakeStorage } from '../../test/fixtures/fake-storage'
import type { AuthOptions } from './types'
import { resolveSessionSettings } from './validate-session'

const resolve = (options: Partial<AuthOptions>) =>
  resolveSessionSettings(options as AuthOptions, options.baseURL as string | undefined)

const errorOf = (options: Partial<AuthOptions>): string => {
  try {
    resolve(options)
    return ''
  } catch (error) {
    return `${(error as { code: string }).code}: ${(error as Error).message}`
  }
}

describe('resolveSessionSettings', () => {
  it('fills in safe defaults', () => {
    // Arrange
    const options = {}

    // Act
    const settings = resolve(options)

    // Assert
    expect(settings.session).toEqual({
      expiresIn: 604_800,
      updateAge: 86_400,
      freshAge: 600,
      maxLifetime: 2_592_000,
      disableRefresh: false,
      cookieCache: { enabled: false, maxAge: 300 },
      storeInDatabase: true,
      bearer: false,
    })
    expect(settings.cookies).toEqual({
      prefix: 'authward',
      secure: undefined,
      domain: undefined,
      sameSite: 'Lax',
      partitioned: false,
    })
    expect(settings.ipAddressHeaders).toEqual([])
    expect(settings.disableCSRFCheck).toBe(false)
  })

  it('rejects lifetimes that make no sense', () => {
    // Arrange
    const cases: Partial<AuthOptions>[] = [
      { session: { expiresIn: 0 } },
      { session: { expiresIn: 1.5 } },
      { session: { expiresIn: 401 * 86_400 } },
      { session: { expiresIn: 3600, updateAge: 7200 } },
      { session: { cookieCache: { enabled: true, maxAge: 2 * 86_400 } } },
    ]

    // Act
    const errors = cases.map(errorOf)

    // Assert
    for (const error of errors) expect(error).toMatch(/^INVALID_OPTIONS: /)
    expect(errors[3]).toContain('session.updateAge')
  })

  it('needs secondary storage before storeSessionInDatabase means anything', () => {
    // Arrange
    const storage = fakeStorage()

    // Act
    const alone = errorOf({ session: { storeSessionInDatabase: true } })
    const storageOnly = resolve({ secondaryStorage: storage })
    const both = resolve({ secondaryStorage: storage, session: { storeSessionInDatabase: true } })
    const broken = errorOf({ secondaryStorage: { get() {} } as never })

    // Assert
    expect(alone).toContain('session.storeSessionInDatabase')
    expect(storageOnly.session.storeInDatabase).toBe(false)
    expect(both.session.storeInDatabase).toBe(true)
    expect(broken).toContain('secondaryStorage')
  })

  it('checks cookie names, domains and IP headers', () => {
    // Arrange
    const fromBase = {
      baseURL: 'https://app.example.com',
      advanced: { crossSubDomainCookies: { enabled: true } },
    }

    // Act
    const prefix = errorOf({ advanced: { cookiePrefix: 'bad prefix;' } })
    const domain = errorOf({
      advanced: { crossSubDomainCookies: { enabled: true, domain: 'x;y' } },
    })
    const noDomain = errorOf({ advanced: { crossSubDomainCookies: { enabled: true } } })
    const header = errorOf({ advanced: { ipAddressHeaders: ['X Forwarded'] } })
    const resolved = resolve({
      ...fromBase,
      advanced: { ...fromBase.advanced, ipAddressHeaders: ['CF-Connecting-IP'] },
    })

    // Assert
    expect(prefix).toContain('advanced.cookiePrefix')
    expect(domain).toContain('crossSubDomainCookies.domain')
    expect(noDomain).toContain('crossSubDomainCookies.domain')
    expect(header).toContain('ipAddressHeaders[0]')
    expect(resolved.cookies.domain).toBe('app.example.com')
    expect(resolved.ipAddressHeaders).toEqual(['cf-connecting-ip'])
  })
})
