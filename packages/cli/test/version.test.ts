import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { TESTED, withVersions } from '../src/init/plan'
import { authwardVersion, cliVersion } from '../src/version'
import { tempDir } from './helpers'

describe('the Authward version init installs', () => {
  it('is the version of this CLI in a new project', () => {
    expect(authwardVersion(tempDir(), undefined)).toBe(cliVersion())
  })

  it('is the installed version when the project has Authward', () => {
    // Arrange
    const cwd = tempDir()
    const core = join(cwd, 'node_modules/@authward/core')
    mkdirSync(core, { recursive: true })
    writeFileSync(join(core, 'package.json'), '{"version":"1.4.2"}')

    // Assert
    expect(authwardVersion(cwd, '^1.0.0')).toBe('1.4.2')
  })

  it.each([
    ['^1.2.3', '1.2.3'],
    ['1.0.0-alpha.4', '1.0.0-alpha.4'],
    ['workspace:*', cliVersion()],
    // The value reaches a shell on Windows, so anything but a version is dropped.
    ['1.0.0 & calc', cliVersion()],
  ])('reads %s from package.json', (range, version) => {
    expect(authwardVersion(tempDir(), range)).toBe(version)
  })

  it('goes on every Authward package, prereleases included', () => {
    expect(withVersions(['@authward/core', 'kysely', 'pg'], '2.0.0-alpha.1')).toEqual([
      '@authward/core@2.0.0-alpha.1',
      'kysely@0.29',
      'pg',
    ])
  })
})

describe('third-party versions', () => {
  it.each([
    ['drizzle', 'drizzle-orm'],
    ['kysely', 'kysely'],
    ['prisma', '@prisma/client'],
    ['mongodb', 'mongodb'],
    ['fastify', 'fastify'],
    ['hono', 'hono'],
  ])('are inside the peer range of @authward/%s', (short, name) => {
    // Arrange
    const manifest = JSON.parse(
      readFileSync(join(import.meta.dirname, '../..', short, 'package.json'), 'utf8'),
    ) as { peerDependencies: Record<string, string> }
    const [low, high] = [...(manifest.peerDependencies[name] ?? '').matchAll(/\d+(?:\.\d+)?/g)]
    const value = (text = ''): number => {
      const [major = 0, minor = 0] = text.split('.').map(Number)
      return major * 1000 + minor
    }

    // Assert
    const version = value(TESTED[name])
    expect(version).toBeGreaterThanOrEqual(value(low?.[0]))
    expect(version).toBeLessThan(value(high?.[0]))
  })
})
