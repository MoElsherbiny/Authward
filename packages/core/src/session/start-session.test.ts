import { describe, expect, it } from 'vitest'
import { fakeAdapter, TEST_SECRET } from '../../test/fixtures/fake-adapter'
import { createAuth } from '../create-auth'
import type { CookieContext } from './session-cookies'
import { rotateSession, sessionMeta, startSession } from './start-session'

async function cookieContext(headers: Record<string, string> = {}) {
  const auth = createAuth({
    secret: TEST_SECRET,
    database: fakeAdapter(),
    baseURL: 'https://app.test',
    advanced: { ipAddressHeaders: ['x-forwarded-for'] },
  })
  const set: string[] = []
  const ctx: CookieContext = {
    context: await auth.$context,
    headers: new Headers(headers),
    request: undefined,
    setHeader: (_name, value) => {
      set.push(value)
    },
  }
  return { ctx, set }
}

describe('startSession and rotateSession', () => {
  it('records where the call came from, from trusted headers only', async () => {
    // Arrange
    const { ctx } = await cookieContext({
      'x-forwarded-for': '10.0.0.1, 203.0.113.9',
      'x-real-ip': '198.51.100.1',
      'user-agent': 'Browser/1.0',
    })

    // Act
    const meta = sessionMeta(ctx)

    // Assert
    expect(meta).toEqual({ ipAddress: '203.0.113.9', userAgent: 'Browser/1.0' })
  })

  it('starts a session and sets a secure, prefixed cookie', async () => {
    // Arrange
    const { ctx, set } = await cookieContext()

    // Act
    const session = await startSession(ctx, 'u1')

    // Assert
    expect(session.userId).toBe('u1')
    expect(set[0]).toMatch(/^__Host-authward\.session_token=/)
    expect(set[0]).toContain('HttpOnly')
    expect(set[0]).toContain('SameSite=Lax')
  })

  it('rotates to a new token and refuses a session that is gone', async () => {
    // Arrange
    const { ctx, set } = await cookieContext()
    const first = await startSession(ctx, 'u1')

    // Act
    const rotated = await rotateSession(ctx, first.id)
    const gone = await rotateSession(ctx, first.id)

    // Assert
    expect(rotated?.id).not.toBe(first.id)
    expect(set).toHaveLength(2)
    expect(set[1]).not.toBe(set[0])
    expect(gone).toBeNull()
    expect(await ctx.context.sessions.findById(first.id)).toBeNull()
  })
})
