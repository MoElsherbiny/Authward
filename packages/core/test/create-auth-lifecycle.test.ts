import { describe, expect, it, vi } from 'vitest'
import { createAuth } from '../src/create-auth'
import { AuthwardError } from '../src/domain/errors'
import { fakeAdapter, TEST_SECRET } from './fixtures/fake-adapter'
import { testPlugin } from './fixtures/test-plugin'

describe('createAuth: lifecycle and auth.api observability', () => {
  it('clears cached init promise on failure and skips already-initialized plugins on retry', async () => {
    // Arrange
    let firstCount = 0
    let secondAttempts = 0
    const auth = createAuth({
      secret: TEST_SECRET,
      database: fakeAdapter(),
      plugins: [
        {
          id: 'first',
          init: () => {
            firstCount++
          },
        },
        {
          id: 'second',
          init: () => {
            secondAttempts++
            if (secondAttempts === 1) throw new Error('transient db outage')
          },
        },
      ],
    })

    // Act
    await expect(auth.$context).rejects.toThrow('transient db outage')
    const context = await auth.$context

    // Assert
    expect(context.basePath).toBe('/api/auth')
    expect(firstCount).toBe(1)
    expect(secondAttempts).toBe(2)
  })

  it('runs synchronous plugin validate hooks during createAuth', () => {
    // Act
    const act = () =>
      createAuth({
        secret: TEST_SECRET,
        database: fakeAdapter(),
        plugins: [
          {
            id: 'strict-plugin',
            validate: () => {
              throw new AuthwardError('INVALID_OPTIONS', { message: 'Plugin config invalid.' })
            },
          },
        ],
      })

    // Assert
    expect(act).toThrow('Plugin config invalid.')
  })

  it('logs 403 access denied and records telemetry on auth.api calls', async () => {
    // Arrange
    const log = vi.fn()
    const spans: string[] = []
    const auth = createAuth({
      secret: TEST_SECRET,
      database: fakeAdapter(),
      plugins: [testPlugin()],
      logger: { log },
      telemetry: {
        traceDatabase: false,
        tracer: {
          startSpan: (name) => {
            spans.push(name)
            return { setAttribute: () => {}, setStatus: () => {}, end: () => {} }
          },
        },
      },
    })

    // Act
    await auth.api.ok()
    await expect(auth.api.forbidden()).rejects.toMatchObject({ code: 'FORBIDDEN' })

    // Assert
    expect(spans).toContain('authward GET /ok')
    expect(spans).toContain('authward GET /test/forbidden')
    expect(log).toHaveBeenCalledWith(
      'warn',
      'Access denied',
      expect.objectContaining({ path: '/test/forbidden', error: 'FORBIDDEN' }),
    )
  })
})
