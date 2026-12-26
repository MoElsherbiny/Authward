import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { configChecks } from '../src/doctor/config-checks'
import { compareVersions, installedVersions, versionChecks } from '../src/doctor/project-checks'
import { secretChecks } from '../src/doctor/secret-checks'
import type { Finding, RawOptions } from '../src/doctor/types'
import { urlChecks } from '../src/doctor/url-checks'
import { tempDir } from './helpers'

const STRONG = 'Zq8vN3rT6yB1kW4mP7xC0hJ5dF2sL9gAeU3oI6tR8nV'

function errors(findings: readonly Finding[]): string[] {
  return findings.filter((finding) => finding.level === 'error').map((finding) => finding.message)
}

function options(value: Record<string, unknown>): RawOptions {
  return value as RawOptions
}

describe('doctor checks', () => {
  it('warns about a short secret and one kept in previousSecrets', () => {
    // Arrange
    const env = { AUTH_SECRET: 'short-but-random-0123456789abcdefgh' }

    // Act
    const findings = secretChecks(options({ previousSecrets: [env.AUTH_SECRET] }), env)

    // Assert
    expect(findings.map((finding) => finding.level)).toEqual(['warn', 'warn'])
    expect(findings[0]?.message).toContain('has 35 characters')
  })

  it('accepts a written secret only when it comes from the environment', () => {
    // Arrange
    const env = { AUTH_SECRET: STRONG }

    // Act
    const fromEnv = secretChecks(options({ secret: STRONG }), env)
    const written = secretChecks(options({ secret: STRONG }), {})

    // Assert
    expect(errors(fromEnv)).toEqual([])
    expect(errors(written)).toHaveLength(1)
  })

  it('fails an http baseURL and warns about an http trusted origin', () => {
    // Arrange
    const value = options({ baseURL: 'http://app.example.com', trustedOrigins: ['http://a.io'] })

    // Act
    const findings = urlChecks(value, {})
    const local = urlChecks(options({ baseURL: 'http://localhost:3000' }), {})

    // Assert
    expect(errors(findings)).toHaveLength(1)
    expect(findings.at(-1)?.level).toBe('warn')
    expect(local[0]?.level).toBe('ok')
  })

  it('fails turned-off CSRF checks, a missing verification sender and plugin order', () => {
    // Arrange
    const value = options({
      advanced: { disableCSRFCheck: true },
      emailAndPassword: { enabled: true, requireEmailVerification: true },
      plugins: [{ id: 'privacy' }, { id: 'audit-log' }],
    })

    // Act
    const found = errors(configChecks(value))

    // Assert
    expect(found).toHaveLength(3)
    expect(found[2]).toContain('List `privacy` after `auditLog`')
  })

  it('warns when rate limits are off', () => {
    // Arrange
    const value = options({ rateLimit: { enabled: false } })

    // Act
    const findings = configChecks(value)

    // Assert
    expect(findings.some((finding) => finding.message.startsWith('Rate limits are off'))).toBe(true)
  })

  it.each([
    [{}, 'warn', 'ipAddressHeaders` is empty'],
    [{ secondaryStorage: { increment: (): number => 1 } }, 'warn', 'ipAddressHeaders` is empty'],
    [{ advanced: { ipAddressHeaders: ['x-real-ip'] } }, 'info', 'count in memory'],
    [
      { advanced: { ipAddressHeaders: ['x-real-ip'] }, rateLimit: { storage: 'database' } },
      'ok',
      'shared through the database',
    ],
    [
      {
        advanced: { ipAddressHeaders: ['x-real-ip'] },
        secondaryStorage: { increment: (): number => 1 },
      },
      'ok',
      'shared through secondary storage',
    ],
    // Core sends the counts to the database when the secondary store can't count.
    [
      { advanced: { ipAddressHeaders: ['x-real-ip'] }, secondaryStorage: {} },
      'ok',
      'shared through the database',
    ],
  ])('tells the truth about rate limits for %j', (value, level, message) => {
    // Act
    const found = configChecks(options(value)).find((finding) =>
      /rate limit/i.test(finding.message),
    )

    // Assert
    expect(found?.level).toBe(level)
    expect(found?.message).toContain(message)
  })

  it('fails a version below a security fix and warns about mixed versions', () => {
    // Arrange
    const installed = new Map([
      ['@authward/core', '1.2.3'],
      ['@authward/plugins', '1.3.0'],
    ])
    const advisory = { package: '@authward/core', fixedIn: '1.2.10', summary: 'A test issue.' }

    // Act
    const findings = versionChecks(installed, [advisory])

    // Assert
    expect(errors(findings)).toEqual(['@authward/core@1.2.3: A test issue. Update to 1.2.10.'])
    expect(findings.at(-1)?.level).toBe('warn')
  })

  it('orders semver prereleases below their release version', () => {
    // Arrange
    const installed = new Map([['@authward/core', '1.0.0-alpha.0']])
    const advisory = { package: '@authward/core', fixedIn: '1.0.0', summary: 'Pre-release bug.' }

    // Act
    const findings = versionChecks(installed, [advisory])

    // Assert
    expect(errors(findings)).toEqual([
      '@authward/core@1.0.0-alpha.0: Pre-release bug. Update to 1.0.0.',
    ])
    expect(compareVersions('1.0.0-alpha.0', '1.0.0')).toBeLessThan(0)
    expect(compareVersions('1.0.0', '1.0.0-alpha.0')).toBeGreaterThan(0)
    expect(compareVersions('1.0.0-alpha', '1.0.0-alpha.1')).toBeLessThan(0)
    expect(compareVersions('1.0.0-alpha.1', '1.0.0-alpha.beta')).toBeLessThan(0)
    expect(compareVersions('1.0.0-alpha.2', '1.0.0-alpha.10')).toBeLessThan(0)
    expect(compareVersions('1.0.0-beta.11', '1.0.0-rc.1')).toBeLessThan(0)
    expect(compareVersions('1.0.0-rc.1', '1.0.0')).toBeLessThan(0)
    expect(compareVersions('1.0.0+build.1', '1.0.0+build.2')).toBe(0)
  })
})

it('keeps invalid URL values and credentials out of diagnostic messages', () => {
  const marker = crypto.randomUUID()
  const findings = urlChecks(
    options({
      baseURL: `invalid-${marker}`,
      trustedOrigins: [`http://user:${marker}@app.test/path`],
    }),
    {},
  )
  expect(findings.some((f) => f.level === 'error')).toBe(true)
  expect(JSON.stringify(findings)).not.toContain(marker)
})

it('rejects non-http/https schemes in baseURL and trustedOrigins', () => {
  const jsUrl = ['javascript', 'alert(1)'].join(':')
  const baseFtp = urlChecks(options({ baseURL: 'ftp://example.com' }), {})
  const baseJs = urlChecks(options({ baseURL: jsUrl }), {})
  const originJs = urlChecks(
    options({ baseURL: 'https://app.example.com', trustedOrigins: [jsUrl, 'ftp://a.example'] }),
    {},
  )

  expect(errors(baseFtp)).toHaveLength(1)
  expect(errors(baseJs)).toHaveLength(1)
  expect(errors(originJs)).toHaveLength(2)
})

it('trims whitespace in AUTH_PREVIOUS_SECRETS and ignores blank entries', () => {
  const blank = secretChecks(options({}), { AUTH_SECRET: STRONG, AUTH_PREVIOUS_SECRETS: '  ,  ' })
  const duplicate = secretChecks(options({}), {
    AUTH_SECRET: STRONG,
    AUTH_PREVIOUS_SECRETS: `  retired-secret-1234567890123456789012345 , ${STRONG} `,
  })

  expect(blank.map((f) => f.level)).toEqual(['ok'])
  expect(duplicate.some((f) => f.message.includes('lists the current secret'))).toBe(true)
})

it('finds hoisted @authward packages in parent node_modules', () => {
  const root = tempDir()
  const pkg = join(root, 'node_modules/@authward/core')
  const app = join(root, 'apps/web')
  mkdirSync(pkg, { recursive: true })
  mkdirSync(app, { recursive: true })
  writeFileSync(join(pkg, 'package.json'), JSON.stringify({ version: '1.2.3' }))

  expect(installedVersions(app).get('@authward/core')).toBe('1.2.3')
})
