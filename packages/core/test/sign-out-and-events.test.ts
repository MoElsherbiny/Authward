import { describe, expect, it } from 'vitest'
import { timingSafeEqual } from '../src/crypto/constant-time'
import { emitEvent } from '../src/events/emit'
import type { AuthEvent } from '../src/events/types'
import { createEndpoint } from '../src/http/endpoint'
import type { AuthPlugin } from '../src/plugins/types'
import { emailAuth, request, signUp } from './fixtures/email-auth'

const emitter: AuthPlugin = {
  id: 'emit-test',
  endpoints: {
    emit: createEndpoint('/test/emit', { method: 'POST' }, async (ctx) => {
      await emitEvent(
        { context: ctx.context, request: ctx.request },
        { type: 'sign-out', userId: null },
      )
      await emitEvent(
        { context: ctx.context },
        { type: 'sign-out', userId: null, ipAddress: '10.0.0.1' },
      )
      return { status: true }
    }),
  },
}

describe('sign out and event details', () => {
  it('signs out safely with or without a session', async () => {
    // Arrange
    const events: AuthEvent[] = []
    const { auth } = emailAuth({ onEvent: (event) => void events.push(event) })
    const { cookie } = await signUp(auth)

    // Act
    const signedIn = await auth.handler(request('/sign-out', { body: {}, cookie }))
    const nobody = await auth.handler(request('/sign-out', { body: {} }))

    // Assert
    expect(signedIn.status).toBe(200)
    expect(nobody.status).toBe(200)
    expect(events.filter((e) => e.type === 'sign-out')).toHaveLength(1)
  })

  it('fills in client details from the request, or leaves them out', async () => {
    // Arrange
    const events: AuthEvent[] = []
    const { auth } = emailAuth({ plugins: [emitter], onEvent: (e) => void events.push(e) })

    // Act
    await auth.handler(request('/test/emit', { body: {} }))

    // Assert
    expect(events).toHaveLength(2)
    expect(events[1]?.ipAddress).toBe('10.0.0.1')
  })

  it('compares bytes of different lengths as unequal', () => {
    // Act
    const result = timingSafeEqual(new Uint8Array([1, 2]), new Uint8Array([1, 2, 3]))

    // Assert
    expect(result).toBe(false)
  })
})
