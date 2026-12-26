import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { passwordlessUser } from '../src/credentials/passwordless-user'
import type { AuthEvent } from '../src/events/types'
import { createEndpoint } from '../src/http/endpoint'
import type { AuthOptions } from '../src/options/types'
import type { AuthPlugin } from '../src/plugins/types'
import { emailAuth, request, signUp } from './fixtures/email-auth'

// A plugin endpoint standing in for a magic link or code that has just proven the email.
const proven = {
  proven: createEndpoint(
    '/test/proven',
    {
      method: 'POST',
      body: z.object({ email: z.string(), disableSignUp: z.boolean().optional() }),
    },
    async (ctx) => {
      const { user, isNew } = await passwordlessUser(ctx, {
        email: ctx.body.email,
        method: 'magic-link',
        disableSignUp: ctx.body.disableSignUp,
        extra: { phoneNumber: '+201000000000' },
      })
      return {
        id: user.id,
        name: user.name,
        email: user.email,
        verified: user.emailVerified,
        isNew,
      }
    },
  ),
}
const plugin: AuthPlugin<typeof proven> = { id: 'proven', endpoints: proven }

function setup(extra: Partial<AuthOptions> = {}) {
  const events: AuthEvent[] = []
  const made = emailAuth({
    plugins: [plugin],
    onEvent: (event) => void events.push(event),
    ...extra,
  })
  return { ...made, events }
}

async function prove(auth: ReturnType<typeof setup>['auth'], body: Record<string, unknown>) {
  const response = await auth.handler(request('/test/proven', { body }))
  return { status: response.status, body: (await response.json()) as Record<string, unknown> }
}

describe('passwordless sign-in users', () => {
  it('creates a verified user named from the email, with the extra columns', async () => {
    // Arrange
    const { auth, adapter, events } = setup()

    // Act
    const result = await prove(auth, { email: ' Ada@Example.com ' })

    // Assert
    expect(result.body).toMatchObject({ name: 'ada', email: 'ada@example.com', verified: true })
    expect(result.body.isNew).toBe(true)
    const row = await adapter.findOne({
      model: 'user',
      where: [{ field: 'email', value: 'ada@example.com' }],
    })
    expect(row).toMatchObject({ phoneNumber: '+201000000000', image: null })
    expect(events.find((e) => e.type === 'user.created')?.detail).toEqual({ method: 'magic-link' })
  })

  it('marks an existing unverified user verified, once', async () => {
    // Arrange
    const { auth, events } = setup()
    await signUp(auth)

    // Act
    const first = await prove(auth, { email: 'ada@example.com' })
    const second = await prove(auth, { email: 'ada@example.com' })

    // Assert
    expect(first.body).toMatchObject({ name: 'Ada', verified: true, isNew: false })
    expect(second.body).toMatchObject({ id: first.body.id, verified: true, isNew: false })
    expect(events.filter((e) => e.type === 'email.verified')).toHaveLength(1)
  })

  it('refuses a new user when sign-up is off, and creates nothing', async () => {
    // Arrange
    const { auth, adapter } = setup()

    // Act
    const result = await prove(auth, { email: 'new@example.com', disableSignUp: true })

    // Assert
    expect(result.status).toBe(403)
    expect(result.body.code).toBe('SIGNUP_DISABLED')
    expect(
      await adapter.findOne({
        model: 'user',
        where: [{ field: 'email', value: 'new@example.com' }],
      }),
    ).toBeNull()
  })

  it('refuses when a database hook blocks the new user', async () => {
    // Arrange
    const { auth } = setup({ databaseHooks: { user: { create: { before: () => false } } } })

    // Act
    const result = await prove(auth, { email: 'blocked@example.com' })

    // Assert
    expect(result.status).toBe(403)
    expect(result.body.code).toBe('FORBIDDEN')
  })
})
