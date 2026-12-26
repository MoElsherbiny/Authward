import { afterEach, describe, expect, it, vi } from 'vitest'
import { fakeAdapter, TEST_SECRET } from '../../test/fixtures/fake-adapter'
import { AuthwardError } from '../domain/errors'
import { createEndpoint } from '../http/endpoint'
import { resolveSecret } from './secret'
import type { AuthOptions } from './types'
import { resolveOptions } from './validate'

const base: AuthOptions = { secret: TEST_SECRET, database: fakeAdapter() }

function messageFor(options: AuthOptions): string {
  try {
    resolveOptions(options, ['ok'])
  } catch (error) {
    expect(error).toBeInstanceOf(AuthwardError)
    expect((error as AuthwardError).code).toBe('INVALID_OPTIONS')
    return (error as AuthwardError).message
  }
  throw new Error('Expected the options to be rejected.')
}

describe('resolveOptions', () => {
  it('fills in safe defaults', () => {
    // Arrange
    const options = base

    // Act
    const resolved = resolveOptions(options, ['ok'])

    // Assert
    expect(resolved.basePath).toBe('/api/auth')
    expect(resolved.maxBodySize).toBe(1024 * 1024)
    expect(resolved.generateId).toBe('random')
    expect(resolved.trustedOrigins).toEqual([])
    expect(resolved.appName).toBe('Authward')
  })

  it.each([
    [{ secret: 'short' }, 'secret'],
    [{ secret: 'my-authward-secret-placeholder-value-123' }, 'secret'],
    [{ secret: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' }, 'secret'],
    [{ baseURL: 'not a url' }, 'baseURL'],
    [{ baseURL: 'ftp://example.com' }, 'baseURL'],
    [{ basePath: 'api/auth' }, 'basePath'],
    [{ basePath: '/api/auth/' }, 'basePath'],
    [{ trustedOrigins: ['https://example.com/path'] }, 'trustedOrigins[0]'],
    [{ advanced: { maxBodySize: 0 } }, 'advanced.maxBodySize'],
    [{ advanced: { maxBodySize: 20 * 1024 * 1024 } }, 'advanced.maxBodySize'],
    [{ advanced: { generateId: 'snowflake' as never } }, 'advanced.generateId'],
    [{ logger: { level: 'loud' as never } }, 'logger.level'],
    [{ database: {} as never }, 'database'],
    [{ database: undefined as never }, 'database'],
  ])('names the option when %o is wrong', (override, option) => {
    // Arrange
    const options = { ...base, ...override } as AuthOptions

    // Act
    const message = messageFor(options)

    // Assert
    expect(message).toContain(`"${option}"`)
  })

  it('rejects two plugins with the same id', () => {
    // Arrange
    const options: AuthOptions = { ...base, plugins: [{ id: 'twin' }, { id: 'twin' }] }

    // Act
    const message = messageFor(options)

    // Assert
    expect(message).toContain('plugins[1]')
    expect(message).toContain('"twin"')
  })

  it('rejects a plugin endpoint name that core already uses', () => {
    // Arrange
    const clash = createEndpoint('/other', { method: 'GET' }, () => null)
    const options: AuthOptions = { ...base, plugins: [{ id: 'clash', endpoints: { ok: clash } }] }

    // Act
    const message = messageFor(options)

    // Assert
    expect(message).toContain('"clash" and "core" both add the endpoint "ok"')
  })

  it('accepts an adapter factory, trusted origins and a root base path', () => {
    // Arrange
    const options: AuthOptions = {
      ...base,
      database: () => fakeAdapter(),
      basePath: '/',
      baseURL: 'https://app.example.com/some/path',
      trustedOrigins: ['https://admin.example.com/'],
    }

    // Act
    const resolved = resolveOptions(options, [])

    // Assert
    expect(resolved.basePath).toBe('')
    expect(resolved.baseURL).toBe('https://app.example.com')
    expect(resolved.trustedOrigins).toEqual(['https://admin.example.com'])
    expect(resolved.adapter.id).toBe('fake')
  })
})

describe('resolveSecret', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('reads AUTH_SECRET when no secret is passed', () => {
    // Arrange
    vi.stubEnv('AUTH_SECRET', TEST_SECRET)

    // Act
    const secret = resolveSecret(undefined)

    // Assert
    expect(secret).toBe(TEST_SECRET)
  })

  it('asks for a secret with npx @authward/cli secret when none is set', () => {
    // Arrange
    vi.stubEnv('AUTH_SECRET', undefined)

    // Act
    const act = () => resolveSecret(undefined)

    // Assert
    expect(act).toThrow(/AUTH_SECRET/)
    expect(act).toThrow(/npx @authward\/cli secret/)
  })

  it('synthesizes an ephemeral secret when invoked by the Authward CLI', () => {
    // Arrange
    vi.stubEnv('AUTH_SECRET', undefined)
    const cliFlag = Symbol.for('authward.cli')
    const globals = globalThis as Record<symbol, unknown>
    globals[cliFlag] = true

    try {
      // Act
      const secret = resolveSecret(undefined)

      // Assert
      expect(secret.length).toBeGreaterThanOrEqual(32)
    } finally {
      delete globals[cliFlag]
    }
  })
})
