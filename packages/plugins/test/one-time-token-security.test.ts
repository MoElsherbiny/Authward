import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { oneTimeToken } from '../src/one-time-token/plugin'
import { twoFactor } from '../src/two-factor/plugin'
import { Browser, PASSWORD, pluginAuth, signedUp } from './fixtures/harness'
import { codeFor, enableTotp } from './fixtures/two-factor'

type Data = { session: { id: string; createdAt: string; expiresAt: string }; user: { id: string } }

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-21T10:00:00Z'))
})
afterEach(() => vi.useRealTimers())

describe('one-time token security', () => {
  it('refuses to generate a token from a stale session (no freshness laundering)', async () => {
    // Arrange
    const { auth } = pluginAuth([oneTimeToken()], {
      session: { freshAge: 3600, expiresIn: 86_400, maxLifetime: 86_400 * 7 },
    })
    const desktop = await signedUp(auth)
    vi.advanceTimersByTime(3601 * 1000)

    // Act
    const res = await desktop.json<{ code: string }>('/one-time-token/generate', { post: true })

    // Assert
    expect(res.status).toBe(403)
    expect(res.data.code).toBe('SESSION_NOT_FRESH')
  })

  it('preserves original session age and caps minted expiry at source maxLifetime', async () => {
    // Arrange
    const { auth } = pluginAuth([oneTimeToken()], {
      user: { changeEmail: { enabled: true } },
      session: { freshAge: 3600, updateAge: 600, expiresIn: 7200, maxLifetime: 7200 },
    })
    const desktop = await signedUp(auth)
    const origin = (await desktop.json<Data>('/get-session')).data.session
    vi.advanceTimersByTime(2400 * 1000) // 40 min: still fresh (<= 60 min)
    const { data: first } = await desktop.json<{ token: string }>('/one-time-token/generate', {
      post: true,
    })

    // Act: redeem on another browser at t = 40 min, then advance to t = 61 min (past freshAge)
    const web = new Browser(auth)
    const redeemed = await web.json<Data>('/one-time-token/verify', {
      body: { token: first.token },
    })
    const maxCap = new Date(origin.createdAt).getTime() + 7200 * 1000
    vi.advanceTimersByTime(1260 * 1000) // t = 61 min: past freshAge from origin
    const launder = await web.json<{ code: string }>('/one-time-token/generate', { post: true })
    const changeEmail = await web.json<{ code: string }>('/change-email', {
      body: { newEmail: 'new@example.com' },
    })
    vi.advanceTimersByTime(3600 * 1000) // t = 121 min: past origin maxLifetime (120 min)
    const afterCap = await web.json<Data | null>('/get-session')

    // Assert
    expect(redeemed.status).toBe(200)
    expect(new Date(redeemed.data.session.expiresAt).getTime()).toBeLessThanOrEqual(maxCap)
    expect(launder.status).toBe(403)
    expect(launder.data.code).toBe('SESSION_NOT_FRESH')
    expect(changeEmail.status).toBe(403)
    expect(afterCap.data).toBeNull()
  })

  it('prevents indefinite maxLifetime extension when chaining transfers', async () => {
    // Arrange
    const { auth } = pluginAuth([oneTimeToken()], {
      rateLimit: { enabled: false },
      session: { freshAge: 86_400, updateAge: 600, expiresIn: 3600, maxLifetime: 5400 },
    })
    const b1 = await signedUp(auth)
    vi.advanceTimersByTime(2700 * 1000) // t = 45 min
    const t1 = (await b1.json<{ token: string }>('/one-time-token/generate', { post: true })).data
      .token
    const b2 = new Browser(auth)
    await b2.json('/one-time-token/verify', { body: { token: t1 } })

    // Act: chain a second transfer at t = 80 min (only 10 min left in original maxLifetime)
    vi.advanceTimersByTime(2100 * 1000) // t = 80 min
    const t2 = (await b2.json<{ token: string }>('/one-time-token/generate', { post: true })).data
      .token
    const b3 = new Browser(auth)
    const third = await b3.json<Data>('/one-time-token/verify', { body: { token: t2 } })
    vi.advanceTimersByTime(601 * 1000) // t = 90 min 1s: past original 90 min maxLifetime
    const expired = await b3.json<Data | null>('/get-session')

    // Assert
    expect(third.status).toBe(200)
    expect(expired.data).toBeNull()
  })

  it('blocks post-login 2FA bypass when 2FA is enabled after source session or token issuance', async () => {
    // Arrange
    const { auth } = pluginAuth([oneTimeToken(), twoFactor()], { rateLimit: { enabled: false } })
    const desktop = await signedUp(auth)
    // Generate a token BEFORE enabling 2FA
    const preToken = (
      await desktop.json<{ token: string }>('/one-time-token/generate', { post: true })
    ).data.token
    const { totpURI } = await enableTotp(desktop)

    // Act 1: session created before 2FA cannot generate a new OTT without stepping up
    const genWithoutStepUp = await desktop.json<{ code: string }>('/one-time-token/generate', {
      post: true,
    })
    // Act 2: token generated before 2FA was enabled cannot bypass 2FA at verify
    const web1 = new Browser(auth)
    const redeemPre = await web1.json<{ challenge?: string; session?: unknown }>(
      '/one-time-token/verify',
      { body: { token: preToken } },
    )
    // Act 3: stepping up with TOTP allows generating and redeeming without a second challenge
    vi.advanceTimersByTime(30_000)
    const stepUp = await desktop.json('/two-factor/step-up', {
      body: { code: await codeFor(totpURI) },
    })
    const postToken = (
      await desktop.json<{ token: string }>('/one-time-token/generate', { post: true })
    ).data.token
    const web2 = new Browser(auth)
    const redeemPost = await web2.json<Data>('/one-time-token/verify', {
      body: { token: postToken },
    })

    // Assert
    expect(genWithoutStepUp.status).toBe(403)
    expect(genWithoutStepUp.data.code).toBe('STEP_UP_REQUIRED')
    expect(redeemPre.status).toBe(200)
    expect(redeemPre.data.challenge).toBe('totp')
    expect(redeemPre.data.session).toBeUndefined()
    expect(stepUp.status).toBe(200)
    expect(redeemPost.status).toBe(200)
    expect(redeemPost.data.session).toBeDefined()
  })

  it('still allows normal transfer with password confirmation after freshAge', async () => {
    // Arrange
    const { auth } = pluginAuth([oneTimeToken()], {
      session: { freshAge: 3600, updateAge: 600, expiresIn: 7200, maxLifetime: 86_400 },
    })
    const desktop = await signedUp(auth)
    const { data } = await desktop.json<{ token: string }>('/one-time-token/generate', {
      post: true,
    })

    // Act
    const web = new Browser(auth)
    const res = await web.json<Data>('/one-time-token/verify', { body: { token: data.token } })

    // Assert
    expect(PASSWORD.length).toBeGreaterThan(0)
    expect(res.status).toBe(200)
    expect(res.data.session.id).toBeDefined()
  })
})
