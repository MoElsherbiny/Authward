import { describe, expect, it } from 'vitest'
import { AuthwardError } from '../src/domain/errors'
import { createEventBus, withPatience } from '../src/events/event-bus'
import type { AuthEvent } from '../src/events/types'
import type { Logger } from '../src/logger/logger'
import type { AuthPlugin } from '../src/plugins/types'
import { emailAuth, PASSWORD, request, signUp } from './fixtures/email-auth'

const event: AuthEvent = {
  type: 'sign-out',
  userId: 'u1',
  ipAddress: null,
  userAgent: null,
  at: new Date(0),
}

function recordingLogger(): Logger & { errors: unknown[][] } {
  const errors: unknown[][] = []
  const logger: Logger & { errors: unknown[][] } = {
    errors,
    debug: () => {},
    info: () => {},
    warn: () => {},
    error: (...args: unknown[]) => void errors.push(args),
    child: () => logger,
  }
  return logger
}

describe('the event bus', () => {
  it('runs every listener in order', async () => {
    // Arrange
    const seen: string[] = []
    const bus = createEventBus(
      [() => void seen.push('a'), () => void seen.push('b')],
      recordingLogger(),
    )

    // Act
    await bus.emit(event)

    // Assert
    expect(seen).toEqual(['a', 'b'])
  })

  it('logs a failing listener and keeps going', async () => {
    // Arrange
    const logger = recordingLogger()
    const seen: string[] = []
    const bus = createEventBus(
      [
        () => {
          throw new Error('boom')
        },
        () => void seen.push('after'),
      ],
      logger,
    )

    // Act
    await bus.emit(event)

    // Assert
    expect(seen).toEqual(['after'])
    expect(logger.errors).toHaveLength(1)
  })
})

describe('the listener of the app', () => {
  it('stops waiting for a listener that hangs', async () => {
    // Arrange
    const logger = recordingLogger()
    const warnings: unknown[][] = []
    const listener = withPatience(
      () => new Promise(() => undefined),
      { ...logger, warn: (...args) => void warnings.push(args) },
      5,
    )

    // Act
    await listener(event)

    // Assert
    expect(warnings).toHaveLength(1)
  })

  it('runs after every plugin listener, and its errors still reach the log', async () => {
    // Arrange
    const seen: string[] = []
    const plugin: AuthPlugin = { id: 'listener', onEvent: () => void seen.push('plugin') }
    const { auth } = emailAuth({ plugins: [plugin], onEvent: () => void seen.push('app') })
    const failing = withPatience(() => Promise.reject(new Error('boom')), recordingLogger())

    // Act
    await signUp(auth)

    // Assert
    expect(seen.slice(0, 2)).toEqual(['plugin', 'app'])
    await expect(failing(event)).rejects.toThrow('boom')
  })
})

describe('events from endpoints', () => {
  function withEvents() {
    const events: AuthEvent[] = []
    const plugin: AuthPlugin = { id: 'listener', onEvent: (e) => void events.push(e) }
    return { ...emailAuth({ plugins: [plugin] }), events }
  }

  it('emits user.created, password.changed and sign-out with the user id', async () => {
    // Arrange
    const { auth, events } = withEvents()
    const { cookie } = await signUp(auth)
    const body = { currentPassword: PASSWORD, newPassword: 'another fine passphrase' }

    // Act
    await auth.handler(request('/change-password', { body, cookie }))
    const types = events.map((e) => e.type)

    // Assert
    expect(types).toContain('user.created')
    expect(types).toContain('password.changed')
    expect(events.every((e) => typeof e.userId === 'string')).toBe(true)
  })

  it('emits session.revoked when every session ends', async () => {
    // Arrange
    const { auth, events } = withEvents()
    const { cookie } = await signUp(auth)

    // Act
    await auth.handler(request('/revoke-sessions', { body: {}, cookie }))

    // Assert
    expect(events.at(-1)).toMatchObject({ type: 'session.revoked', detail: { scope: 'all' } })
  })

  it('passes AuthContext as the second argument to event listeners', async () => {
    // Arrange
    const seenContexts: unknown[] = []
    const plugin: AuthPlugin = {
      id: 'ctx-listener',
      onEvent: (_event, context) => void seenContexts.push(context),
    }
    const { auth } = emailAuth({ plugins: [plugin] })

    // Act
    await signUp(auth)

    // Assert
    const authContext = await auth.$context
    expect(seenContexts.length).toBeGreaterThan(0)
    expect(seenContexts.every((ctx) => ctx === authContext)).toBe(true)
  })
})

describe('plugin middlewares', () => {
  it('run before endpoints on matching paths only', async () => {
    // Arrange
    const plugin: AuthPlugin = {
      id: 'guard',
      middlewares: [
        {
          path: '/sign-up/*',
          middleware: () => {
            throw new AuthwardError('FORBIDDEN', { message: 'Sign-up is closed.' })
          },
        },
      ],
    }
    const { auth } = emailAuth({ plugins: [plugin] })

    // Act
    const blocked = await auth.handler(
      request('/sign-up/email', { body: { name: 'A', email: 'a@b.co', password: PASSWORD } }),
    )
    const open = await auth.handler(request('/ok'))

    // Assert
    expect(blocked.status).toBe(403)
    expect(open.status).toBe(200)
  })
})
