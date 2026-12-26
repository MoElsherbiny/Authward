import { describe, expect, it } from 'vitest'
import { createEndpoint } from '../src/http/endpoint'
import type { AuthPlugin } from '../src/plugins/types'
import { assertNotBlocked, finishChallenge, mayHoldSession } from '../src/sign-in/gate'
import type { SignInDecision } from '../src/sign-in/types'
import { emailAuth, PASSWORD, request, signUp } from './fixtures/email-auth'

const verify = createEndpoint('/late/verify', { method: 'POST' }, (ctx) =>
  finishChallenge(ctx, 'code'),
)
const check = createEndpoint('/late/check', { method: 'POST' }, async (ctx) => {
  const user = await ctx.context.store.findOne<{ id: string }>('user', [])
  if (!user) throw new Error('no user')
  await assertNotBlocked(ctx, user as Parameters<typeof assertNotBlocked>[1], 'code')
  return { ok: true }
})

/** An app with a signed-up user and a gate whose answer the test can change. */
async function setup() {
  const gate: { decision: SignInDecision | undefined } = { decision: undefined }
  const plugin: AuthPlugin = {
    id: 'late',
    endpoints: { lateVerify: verify, lateCheck: check },
    signIn: {
      assess: () => gate.decision,
      challengeMethods: () => ['code'],
      mayHoldSession: () => true,
    },
  }
  const { auth, adapter } = emailAuth({ plugins: [plugin] })
  await signUp(auth)
  const challenge = async () => {
    gate.decision = { action: 'challenge' }
    const response = await auth.handler(
      request('/sign-in/email', { body: { email: 'ada@example.com', password: PASSWORD } }),
    )
    return response.headers
      .getSetCookie()
      .map((cookie) => cookie.slice(0, cookie.indexOf(';')))
      .filter((pair) => !pair.endsWith('='))
      .join('; ')
  }
  const post = async (path: string, cookie = '') => {
    const response = await auth.handler(request(path, { body: {}, cookie }))
    return { status: response.status, body: (await response.json()) as { code?: string } }
  }
  return { auth, adapter, gate, challenge, post }
}

describe('a sign-in that changes between its two steps', () => {
  it('refuses the second step of a user deleted meanwhile', async () => {
    // Arrange
    const { adapter, challenge, post } = await setup()
    const cookie = await challenge()
    const sessions = adapter.tables.session?.length ?? 0
    adapter.tables.user?.splice(0)

    // Act
    const { body } = await post('/late/verify', cookie)

    // Assert
    expect(body.code).toBe('CHALLENGE_REQUIRED')
    expect(adapter.tables.session).toHaveLength(sessions)
  })

  it('refuses the second step of a user blocked meanwhile', async () => {
    // Arrange
    const { adapter, gate, challenge, post } = await setup()
    const cookie = await challenge()
    const sessions = adapter.tables.session?.length ?? 0
    gate.decision = { action: 'block' }

    // Act
    const { body } = await post('/late/verify', cookie)

    // Assert
    expect(body.code).toBe('SIGN_IN_BLOCKED')
    expect(adapter.tables.session).toHaveLength(sessions)
  })
})

describe('assertNotBlocked', () => {
  it.each<[string, SignInDecision | undefined, string | undefined]>([
    ['refuses a blocked user', { action: 'block' }, 'SIGN_IN_BLOCKED'],
    ['does not ask for a challenge again', { action: 'challenge' }, undefined],
    ['lets everyone else through', undefined, undefined],
  ])('%s', async (_label, decision, code) => {
    // Arrange
    const { gate, post } = await setup()
    gate.decision = decision

    // Act
    const { body } = await post('/late/check')

    // Assert
    expect(body.code).toBe(code)
  })
})

describe('mayHoldSession', () => {
  it('is false for a user who is gone, whatever plugins say', async () => {
    // Arrange
    const { auth, adapter } = await setup()
    const context = await auth.$context
    const id = String(adapter.tables.user?.[0]?.id)

    // Act
    const present = await mayHoldSession({ context }, id)
    adapter.tables.user?.splice(0)
    const gone = await mayHoldSession({ context }, id)

    // Assert
    expect([present, gone]).toEqual([true, false])
  })
})
