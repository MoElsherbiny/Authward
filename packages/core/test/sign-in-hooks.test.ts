import { describe, expect, it } from 'vitest'
import { AuthwardError } from '../src/domain/errors'
import type { AuthEvent } from '../src/events/types'
import type { AuthPlugin } from '../src/plugins/types'
import { emailAuth, PASSWORD, request, signUp } from './fixtures/email-auth'

const signIn = () =>
  request('/sign-in/email', { body: { email: 'ada@example.com', password: PASSWORD } })

describe('onSuccess hooks', () => {
  it('signs in even when an onSuccess hook throws, and still emits the event', async () => {
    // Arrange
    const events: AuthEvent[] = []
    const failing: AuthPlugin = {
      id: 'failing',
      signIn: {
        onSuccess: () => {
          throw new Error('cart service is down')
        },
      },
    }
    const { auth } = emailAuth({ plugins: [failing], onEvent: (e) => void events.push(e) })
    await signUp(auth)

    // Act
    const response = await auth.handler(signIn())

    // Assert
    expect(response.status).toBe(200)
    expect(events.map((event) => event.type)).toContain('sign-in.succeeded')
  })

  it('ends the new session when a required onSuccess hook throws', async () => {
    // Arrange
    const events: AuthEvent[] = []
    const required: AuthPlugin = {
      id: 'required',
      signIn: {
        onSuccessRequired: true,
        onSuccess: () => {
          throw new AuthwardError('FORBIDDEN')
        },
      },
    }
    const { auth } = emailAuth({ plugins: [required], onEvent: (e) => void events.push(e) })
    const { response: created } = await signUp(auth)
    const { user } = (await created.json()) as { user: { id: string } }
    const context = await auth.$context
    await context.sessions.revokeForUser(user.id)

    // Act
    const response = await auth.handler(signIn())

    // Assert
    expect(response.status).toBe(403)
    expect(await context.sessions.listForUser(user.id)).toEqual([])
    expect(events.map((event) => event.type)).not.toContain('sign-in.succeeded')
  })
})
