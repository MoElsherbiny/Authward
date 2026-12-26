import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { AuthwardError } from '../src/domain/errors'
import type { AuthEvent } from '../src/events/types'
import { createEndpoint } from '../src/http/endpoint'
import type { AuthPlugin } from '../src/plugins/types'
import { completeSignIn, finishChallenge } from '../src/sign-in/gate'
import { failPendingSignIn, readPendingSignIn } from '../src/sign-in/pending'
import type { SignInDecision, SignInSuccess } from '../src/sign-in/types'
import { emailAuth, PASSWORD, request, signUp } from './fixtures/email-auth'

const verifyEndpoint = createEndpoint(
  '/gate/verify',
  { method: 'POST', body: z.object({ code: z.string() }) },
  async (ctx) => {
    const pending = await readPendingSignIn(ctx)
    if (ctx.body.code === '123456')
      return finishChallenge(ctx, 'code', { pendingFor: pending.userId })
    await failPendingSignIn(ctx)
    throw new AuthwardError('BAD_REQUEST', { message: 'Wrong code.' })
  },
)

interface GateLog {
  challenged: number
  successes: SignInSuccess[]
}

function gatePlugin(decision: SignInDecision | undefined, methods: string[] = ['code']) {
  const log: GateLog = { challenged: 0, successes: [] }
  const plugin: AuthPlugin = {
    id: 'gate',
    endpoints: { gateVerify: verifyEndpoint },
    signIn: {
      assess: () => decision,
      challengeMethods: () => methods,
      onChallenge: () => {
        log.challenged++
      },
      onSuccess: (success) => {
        log.successes.push(success)
      },
    },
  }
  return { plugin, log }
}

function setup(decision: SignInDecision | undefined, methods?: string[]) {
  const events: AuthEvent[] = []
  const { plugin, log } = gatePlugin(decision, methods)
  const { auth } = emailAuth({ plugins: [plugin], onEvent: (event) => void events.push(event) })
  return { auth, log, events }
}

const signIn = (password = PASSWORD) =>
  request('/sign-in/email', { body: { email: 'ada@example.com', password } })

function challengeCookie(response: Response): string {
  const header = response.headers
    .getSetCookie()
    .find((cookie) => cookie.startsWith('authward.sign_in_challenge='))
  if (!header) throw new Error('no challenge cookie')
  return header.slice(0, header.indexOf(';'))
}

describe('the sign-in gate', () => {
  it('starts a session when no plugin objects', async () => {
    // Arrange
    const { auth, log, events } = setup(undefined)
    await signUp(auth)

    // Act
    const response = await auth.handler(signIn())

    // Assert
    expect((await response.json()).session).toBeDefined()
    expect(log.successes[0]?.challengePassed).toBeNull()
    expect(events.map((event) => event.type)).toContain('sign-in.succeeded')
  })

  it('answers with a challenge and no session when a plugin asks for one', async () => {
    // Arrange
    const { auth, log, events } = setup({ action: 'challenge', reason: 'new-device' })
    await signUp(auth)

    // Act
    const response = await auth.handler(signIn())
    const cookies = response.headers.getSetCookie()

    // Assert
    expect(await response.json()).toEqual({ challenge: 'code', methods: ['code'] })
    expect(cookies.some((cookie) => cookie.startsWith('authward.session_token='))).toBe(false)
    expect(cookies.some((cookie) => cookie.startsWith('authward.known_device='))).toBe(false)
    expect(log.challenged).toBe(1)
    expect(events.at(-1)).toMatchObject({
      type: 'sign-in.challenged',
      detail: { reason: 'new-device' },
    })
  })

  it('starts the session once the challenge passes, and only once', async () => {
    // Arrange
    const { auth, log } = setup({ action: 'challenge' })
    await signUp(auth)
    const cookie = challengeCookie(await auth.handler(signIn()))

    // Act
    const passed = await auth.handler(request('/gate/verify', { body: { code: '123456' }, cookie }))
    const again = await auth.handler(request('/gate/verify', { body: { code: '123456' }, cookie }))

    // Assert
    expect((await passed.json()).session).toBeDefined()
    expect(log.successes[0]?.challengePassed).toBe('code')
    expect((await again.json()).code).toBe('CHALLENGE_REQUIRED')
  })

  it('locks the challenge after five wrong codes', async () => {
    // Arrange
    const { auth } = setup({ action: 'challenge' })
    await signUp(auth)
    const cookie = challengeCookie(await auth.handler(signIn()))
    const wrong = () => auth.handler(request('/gate/verify', { body: { code: '000000' }, cookie }))
    for (let i = 0; i < 4; i++) await wrong()

    // Act
    const fifth = await wrong()
    const right = await auth.handler(request('/gate/verify', { body: { code: '123456' }, cookie }))

    // Assert
    expect((await fifth.json()).code).toBe('CHALLENGE_LOCKED')
    expect((await right.json()).code).toBe('CHALLENGE_REQUIRED')
  })

  it('blocks the sign-in when a plugin says so', async () => {
    // Arrange
    const { auth, events } = setup({ action: 'block', reason: 'impossible-travel' })
    await signUp(auth)

    // Act
    const response = await auth.handler(signIn())

    // Assert
    expect(response.status).toBe(403)
    expect((await response.json()).code).toBe('SIGN_IN_BLOCKED')
    expect(events.at(-1)?.type).toBe('sign-in.blocked')
  })

  it('blocks a challenge no plugin can check', async () => {
    // Arrange
    const { auth } = setup({ action: 'challenge' }, [])
    await signUp(auth)

    // Act
    const response = await auth.handler(signIn())

    // Assert
    expect((await response.json()).code).toBe('SIGN_IN_BLOCKED')
  })

  it('emits sign-in.failed for a wrong password', async () => {
    // Arrange
    const { auth, events } = setup(undefined)
    await signUp(auth)

    // Act
    await auth.handler(signIn('not the password'))

    // Assert
    expect(events.at(-1)).toMatchObject({
      type: 'sign-in.failed',
      detail: { email: 'ada@example.com' },
    })
  })

  it('blocks finishChallenge if a gate decides to block before completion (e.g. user banned)', async () => {
    // Arrange
    let banned = false
    const events: AuthEvent[] = []
    const plugin: AuthPlugin = {
      id: 'ban-mid-challenge',
      endpoints: { gateVerify: verifyEndpoint },
      signIn: {
        assess: () =>
          banned ? { action: 'block', reason: 'banned' } : { action: 'challenge', reason: '2fa' },
        challengeMethods: () => ['code'],
      },
    }
    const { auth } = emailAuth({ plugins: [plugin], onEvent: (event) => void events.push(event) })
    await signUp(auth)
    const cookie = challengeCookie(await auth.handler(signIn()))
    banned = true

    // Act
    const response = await auth.handler(
      request('/gate/verify', { body: { code: '123456' }, cookie }),
    )

    // Assert
    expect(response.status).toBe(403)
    expect((await response.json()).code).toBe('SIGN_IN_BLOCKED')
    expect(events.at(-1)).toMatchObject({ type: 'sign-in.blocked', detail: { reason: 'banned' } })
  })

  it('passes what the first factor proved to every gate', async () => {
    // Arrange
    const seen: Array<Record<string, unknown>> = []
    const strong = createEndpoint(
      '/gate/strong',
      { method: 'POST', body: z.object({ userId: z.string() }) },
      async (ctx) => {
        const user = await ctx.context.store.findOne<{ id: string; email: string; name: string }>(
          'user',
          [{ field: 'id', value: ctx.body.userId }],
        )
        if (!user) throw new AuthwardError('NOT_FOUND')
        return completeSignIn(ctx as never, user as never, 'strong', { multiFactor: true })
      },
    )
    const plugin: AuthPlugin = {
      id: 'strong',
      endpoints: { strong },
      signIn: { assess: (attempt) => void seen.push({ ...attempt.facts }) },
    }
    const { auth } = emailAuth({ plugins: [plugin] })
    const { response: created } = await signUp(auth)
    const { user } = (await created.json()) as { user: { id: string } }

    // Act
    const response = await auth.handler(request('/gate/strong', { body: { userId: user.id } }))

    // Assert
    expect(response.status).toBe(200)
    expect(seen).toEqual([{ multiFactor: true }])
  })
})
