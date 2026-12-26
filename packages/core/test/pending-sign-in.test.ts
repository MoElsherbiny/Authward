import { afterEach, describe, expect, it, vi } from 'vitest'
import { createEndpoint } from '../src/http/endpoint'
import type { AuthPlugin } from '../src/plugins/types'
import {
  CHALLENGE_TTL,
  consumePendingSignIn,
  createPendingSignIn,
  failPendingSignIn,
  readPendingSignIn,
} from '../src/sign-in/pending'
import { emailAuth, request } from './fixtures/email-auth'

const pendingPlugin: AuthPlugin = {
  id: 'pending-test',
  endpoints: {
    start: createEndpoint('/test/start', { method: 'POST' }, async (ctx) => {
      await createPendingSignIn(ctx, 'user:with:colons', 'email/password')
      return { status: true }
    }),
    read: createEndpoint('/test/read', { method: 'POST' }, (ctx) => readPendingSignIn(ctx)),
    fail: createEndpoint('/test/fail', { method: 'POST' }, async (ctx) => {
      await failPendingSignIn(ctx)
      return { status: true }
    }),
    consume: createEndpoint('/test/consume', { method: 'POST' }, (ctx) =>
      consumePendingSignIn(ctx),
    ),
  },
}

/** Starts a pending sign-in and returns a caller that sends its cookie. */
async function started() {
  const { auth } = emailAuth({ plugins: [pendingPlugin] })
  const first = await auth.handler(request('/test/start', { body: {} }))
  const cookie = (first.headers.getSetCookie()[0] ?? '').split(';')[0] ?? ''
  const call = async (path: string, sent = cookie) => {
    const response = await auth.handler(request(path, { body: {}, cookie: sent }))
    return { status: response.status, data: (await response.json()) as Record<string, unknown> }
  }
  return { call, cookie }
}

describe('pending sign-ins', () => {
  afterEach(() => vi.useRealTimers())

  it('keeps the user and method, even with colons and slashes in them', async () => {
    // Arrange
    const { call } = await started()

    // Act
    const read = await call('/test/read')

    // Assert
    expect(read.data).toEqual({ userId: 'user:with:colons', method: 'email/password', failures: 0 })
  })

  it('refuses a missing, altered or expired cookie', async () => {
    // Arrange
    vi.useFakeTimers({ toFake: ['Date'] })
    const { call, cookie } = await started()
    const [name] = cookie.split('=')

    // Act
    const missing = await call('/test/read', '')
    const altered = await call('/test/read', `${name}=forged.value`)
    vi.advanceTimersByTime((CHALLENGE_TTL + 1) * 1000)
    const expired = await call('/test/read')

    // Assert
    expect(missing.data.code).toBe('CHALLENGE_REQUIRED')
    expect(altered.data.code).toBe('CHALLENGE_REQUIRED')
    expect(expired.data.code).toBe('CHALLENGE_REQUIRED')
  })

  it('counts wrong codes and locks on the fifth', async () => {
    // Arrange
    const { call } = await started()
    const statuses: unknown[] = []

    // Act
    for (let i = 0; i < 5; i++) statuses.push((await call('/test/fail')).data.code ?? 'ok')
    const after = await call('/test/read')

    // Assert
    expect(statuses).toEqual(['ok', 'ok', 'ok', 'ok', 'CHALLENGE_LOCKED'])
    expect(after.data.code).toBe('CHALLENGE_REQUIRED')
  })

  it('is used up once, and failing or using a missing one is refused', async () => {
    // Arrange
    const { call } = await started()

    // Act
    const first = await call('/test/consume')
    const second = await call('/test/consume')
    const fail = await call('/test/fail', '')

    // Assert
    expect(first.data.userId).toBe('user:with:colons')
    expect(second.data.code).toBe('CHALLENGE_REQUIRED')
    expect(fail.data.code).toBe('CHALLENGE_REQUIRED')
  })
})
