import { describe, expect, it, vi } from 'vitest'
import { createAuth } from '../src/create-auth'
import { AuthwardError } from '../src/domain/errors'
import { fakeAdapter, TEST_SECRET } from './fixtures/fake-adapter'
import { testPlugin } from './fixtures/test-plugin'

describe('endpoint hooks', () => {
  it('lets a before hook change the input before validation', async () => {
    // Arrange
    const auth = createAuth({
      secret: TEST_SECRET,
      database: fakeAdapter(),
      plugins: [testPlugin()],
      hooks: {
        before: (ctx) => (ctx.path === '/test/greet' ? { body: { name: 'Hooked' } } : undefined),
      },
    })

    // Act
    const result = await auth.api.greet({ body: { name: 'Ada' } })

    // Assert
    expect(result.greeting).toBe('Hello Hooked')
  })

  it('lets a before hook stop a request by throwing', async () => {
    // Arrange
    const auth = createAuth({
      secret: TEST_SECRET,
      database: fakeAdapter(),
      hooks: {
        before: () => {
          throw new AuthwardError('TOO_MANY_REQUESTS')
        },
      },
    })

    // Act
    const response = await auth.handler(new Request('https://app.test/api/auth/ok'))

    // Assert
    expect(response.status).toBe(429)
  })

  it('lets an after hook replace the result, and runs plugin hooks only where they match', async () => {
    // Arrange
    const pluginAfter = vi.fn(() => ({ replaced: true }))
    const auth = createAuth({
      secret: TEST_SECRET,
      database: fakeAdapter(),
      plugins: [
        testPlugin(),
        {
          id: 'watcher',
          hooks: { after: [{ matcher: (ctx) => ctx.path === '/ok', handler: pluginAfter }] },
        },
      ],
      hooks: { after: () => undefined },
    })

    // Act
    const okResult = await auth.api.ok()
    const greet = await auth.api.greet({ body: { name: 'Ada' } })

    // Assert
    expect(okResult).toEqual({ replaced: true })
    expect(greet).toEqual({ greeting: 'Hello Ada' })
    expect(pluginAfter).toHaveBeenCalledOnce()
  })

  it('shows after hooks the response headers and sends what they add', async () => {
    // Arrange
    const seen: string[] = []
    const auth = createAuth({
      secret: TEST_SECRET,
      database: fakeAdapter(),
      plugins: [
        {
          id: 'header-watcher',
          hooks: {
            after: [
              {
                matcher: () => true,
                handler: (ctx) => {
                  seen.push(...ctx.responseHeaders.keys())
                  ctx.responseHeaders.append('set-cookie', 'extra=1; Path=/')
                },
              },
            ],
          },
        },
      ],
    })

    // Act
    const response = await auth.handler(new Request('https://app.test/api/auth/ok'))

    // Assert
    expect(seen).not.toContain('set-cookie')
    expect(response.headers.getSetCookie()).toContain('extra=1; Path=/')
  })

  it('runs database hooks through the context store', async () => {
    // Arrange
    const after = vi.fn()
    const auth = createAuth({
      secret: TEST_SECRET,
      database: fakeAdapter(),
      databaseHooks: { user: { create: { after } } },
    })
    const context = await auth.$context

    // Act
    await context.store.create('user', {
      name: 'Ada',
      email: 'ada@example.com',
      emailVerified: false,
    })

    // Assert
    expect(after.mock.calls[0]?.[0]).toMatchObject({ name: 'Ada' })
  })
})
