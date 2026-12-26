import { afterEach, describe, expect, it, vi } from 'vitest'
import { createEndpoint } from '../src/http/endpoint'
import type { AuthPlugin } from '../src/plugins/types'
import { requireSession } from '../src/session/current-session'
import { markSteppedUp, steppedUpWithin } from '../src/sign-in/step-up'
import { emailAuth, request, signUp } from './fixtures/email-auth'

const stepUpPlugin: AuthPlugin = {
  id: 'step-up-test',
  endpoints: {
    mark: createEndpoint('/test/mark', { method: 'POST' }, async (ctx) => {
      const { session } = await requireSession(ctx)
      await markSteppedUp(ctx, session.id)
      return { status: true }
    }),
    check: createEndpoint('/test/check', { method: 'POST' }, async (ctx) => {
      const { session } = await requireSession(ctx)
      return { fresh: await steppedUpWithin(ctx, session.id, 600) }
    }),
  },
}

async function signedIn() {
  const { auth } = emailAuth({ plugins: [stepUpPlugin] })
  const { cookie } = await signUp(auth)
  const call = async (path: string) => {
    const response = await auth.handler(request(path, { body: {}, cookie }))
    return (await response.json()) as Record<string, unknown>
  }
  return call
}

describe('step-up proofs', () => {
  afterEach(() => vi.useRealTimers())

  it('is missing until the session confirms a second factor', async () => {
    // Arrange
    const call = await signedIn()

    // Act
    const before = await call('/test/check')
    await call('/test/mark')
    const after = await call('/test/check')

    // Assert
    expect(before).toEqual({ fresh: false })
    expect(after).toEqual({ fresh: true })
  })

  it('goes stale after the window and can be renewed', async () => {
    // Arrange
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-20T10:00:00Z') })
    const call = await signedIn()
    await call('/test/mark')

    // Act
    vi.setSystemTime(new Date('2026-12-20T10:11:00Z'))
    const stale = await call('/test/check')
    await call('/test/mark')
    const renewed = await call('/test/check')

    // Assert
    expect(stale).toEqual({ fresh: false })
    expect(renewed).toEqual({ fresh: true })
  })

  it('expires after the row TTL even when a larger window is asked, and handles concurrent marks', async () => {
    // Arrange
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-20T10:00:00Z') })
    const { auth } = emailAuth({ plugins: [stepUpPlugin] })
    const { cookie } = await signUp(auth)
    const ctx = await auth.$context
    const session = (await auth.api.getSession({ headers: { cookie } }))?.session
    if (!session) throw new Error('expected session')

    // Act: concurrent markSteppedUp calls should not throw CONFLICT
    await Promise.all([
      markSteppedUp({ context: ctx }, session.id),
      markSteppedUp({ context: ctx }, session.id),
    ])
    // Advance past 3600s KEEP_FOR while asking for a 7200s window
    vi.setSystemTime(new Date('2026-12-20T11:30:00Z'))
    const expired = await steppedUpWithin({ context: ctx }, session.id, 7200)

    // Assert
    expect(expired).toBe(false)
  })
})
