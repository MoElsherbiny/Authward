import { afterEach, describe, expect, it, vi } from 'vitest'
import { clearJwksCache } from '../../src/oauth/id-token'
import type { ProviderEndpoints } from '../../src/oauth/types'
import { request } from '../fixtures/email-auth'
import { ada, by, signedIn } from '../fixtures/google-user'
import { signInWith } from '../fixtures/oauth-auth'

afterEach(clearJwksCache)

const unlink = (cookie: string) =>
  request('/unlink-account', { cookie, body: { providerId: 'google' } })

/** Adds a password account, so the provider is not the last way in. */
function addPassword(app: Awaited<ReturnType<typeof signedIn>>) {
  const { userId } = app.account()
  app.adapter.tables.account?.push({ id: 'pw', userId, providerId: 'credential' })
}

describe('a provider that moves its signing keys', () => {
  it('is looked up again at once when an ID token stops verifying', async () => {
    // Arrange
    const moved = { jwks: 'https://old.example/keys' }
    const find = vi.fn(async (): Promise<ProviderEndpoints> => {
      const { authorization, token } = app.mock.routes
      return { authorization, token, issuer: 'https://accounts.google.com', jwks: moved.jwks }
    })
    const app = await signedIn()
    const provider = (await app.auth.$context).resolved.socialProviders.get('google')
    Object.assign(provider ?? {}, { endpoints: find })
    const before = await signInWith(app.auth, app.mock, ada, by)

    // Act
    moved.jwks = app.mock.routes.jwks ?? ''
    const after = await signInWith(app.auth, app.mock, ada, by)

    // Assert
    expect(before.location).toContain('error=invalid_id_token')
    expect(after.location).toBe('/')
  })
})

describe('ending access at the provider', () => {
  it('logs a refusal and still unlinks', async () => {
    // Arrange
    const log = vi.fn()
    const app = await signedIn({}, { logger: { log } })
    addPassword(app)
    vi.spyOn((await app.auth.$context).resolved, 'fetch').mockResolvedValue(
      new Response(null, { status: 503 }),
    )

    // Act
    const response = await app.auth.handler(unlink(app.cookie))

    // Assert
    expect(response.status).toBe(200)
    expect(JSON.stringify(log.mock.calls)).toContain('A provider did not end its access')
  })

  it('sends the access token when there is no refresh token, through the provider way', async () => {
    // Arrange
    const revokeToken = vi.fn(async () => {})
    const app = await signedIn({ revokeToken })
    app.account().refreshToken = null
    addPassword(app)

    // Act
    await app.auth.handler(unlink(app.cookie))

    // Assert
    expect(revokeToken).toHaveBeenCalledWith(
      expect.objectContaining({ token: expect.stringMatching(/^at-/), hint: 'access_token' }),
    )
  })
})
