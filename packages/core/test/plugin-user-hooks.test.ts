import { describe, expect, it } from 'vitest'
import { AuthwardError } from '../src/domain/errors'
import type { AuthEvent } from '../src/events/types'
import { createEndpoint } from '../src/http/endpoint'
import type { AuthPlugin } from '../src/plugins/types'
import { mayHoldSession } from '../src/sign-in/gate'
import { emailAuth, PASSWORD, request, signUp } from './fixtures/email-auth'

const signIn = () =>
  request('/sign-in/email', { body: { email: 'ada@example.com', password: PASSWORD } })

/** A plugin that turns users off by name, and lets a test change the name during a sign-in. */
function banPlugin(during: () => Promise<void>): AuthPlugin {
  return {
    id: 'ban',
    signIn: {
      // Runs after the user was read, as a slow password check does.
      assess: async () => {
        await during()
        return undefined
      },
      mayHoldSession: (user) => user.name !== 'Banned',
    },
  }
}

describe('whether a user may hold a session', () => {
  it('takes back a session when the user was turned off during the sign-in', async () => {
    // Arrange
    const events: AuthEvent[] = []
    let ban: () => Promise<void> = async () => undefined
    const { auth, adapter } = emailAuth({
      plugins: [banPlugin(() => ban())],
      onEvent: (event) => void events.push(event),
    })
    await signUp(auth)
    const context = await auth.$context
    await context.store.deleteMany('session', [])
    ban = async () => void (await context.store.updateMany('user', [], { name: 'Banned' }))

    // Act
    const response = await auth.handler(signIn())

    // Assert
    expect((await response.json()).code).toBe('SIGN_IN_BLOCKED')
    expect(adapter.tables.session).toHaveLength(0)
    expect(events.map((event) => event.type)).toContain('sign-in.blocked')
  })

  it('answers no for a user who is gone', async () => {
    // Arrange
    const { auth } = emailAuth({ plugins: [banPlugin(async () => undefined)] })
    const context = await auth.$context

    // Act & Assert
    expect(await mayHoldSession({ context }, 'nobody')).toBe(false)
  })

  it('answers with the error a plugin gives in place of the usual one', async () => {
    // Arrange
    const error = new AuthwardError('SSO_REQUIRED', { status: 403, message: 'Use SSO.' })
    const plugin: AuthPlugin = {
      id: 'sso-only',
      signIn: { assess: () => ({ action: 'block', reason: 'sso', error }) },
    }
    const { auth } = emailAuth({ plugins: [plugin] })
    await signUp(auth)

    // Act
    const response = await auth.handler(signIn())

    // Assert
    expect(response.status).toBe(403)
    expect((await response.json()).code).toBe('SSO_REQUIRED')
  })
})

describe('a plugin’s part in deleting a user', () => {
  const remove = (cookie: string) =>
    request('/delete-user', { cookie, body: { password: PASSWORD } })

  it('can refuse before anything runs, and undo everything from inside', async () => {
    // Arrange
    const refuse = () => {
      throw new AuthwardError('FORBIDDEN', { message: 'Not yet.' })
    }
    const before: string[] = []
    const user = { deleteUser: { enabled: true, beforeDelete: () => void before.push('app') } }
    const early = emailAuth({ user, plugins: [{ id: 'early', userDeletion: { check: refuse } }] })
    const late = emailAuth({ user, plugins: [{ id: 'late', userDeletion: { run: refuse } }] })

    // Act
    const answers: number[] = []
    for (const { auth } of [early, late]) {
      const { cookie } = await signUp(auth)
      answers.push((await auth.handler(remove(cookie))).status)
    }

    // Assert
    expect(answers).toEqual([403, 403])
    expect(before).toEqual(['app'])
    expect(early.adapter.tables.user).toHaveLength(1)
    expect(late.adapter.tables.user).toHaveLength(1)
    expect(late.adapter.tables.account).toHaveLength(1)
  })
})

describe('the order of event listeners', () => {
  it('runs plugins before the app, so a slow app callback never delays them', async () => {
    // Arrange
    const order: string[] = []
    const emit = createEndpoint('/emit', { method: 'GET' }, async (ctx) => {
      await ctx.context.events.emit(
        { type: 'x', userId: null, ipAddress: null, userAgent: null, at: new Date() },
        ctx.context,
      )
      return { ok: true }
    })
    const { auth } = emailAuth({
      onEvent: () => void order.push('app'),
      plugins: [{ id: 'p', endpoints: { emit }, onEvent: () => void order.push('plugin') }],
    })

    // Act
    await auth.handler(request('/emit'))

    // Assert
    expect(order).toEqual(['plugin', 'app'])
  })
})
