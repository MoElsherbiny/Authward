import { describe, expect, it } from 'vitest'
import type { ProviderSignIn } from '../../src/oauth/link-user'
import { openProviderProof, sealProviderProof } from '../../src/oauth/proof'
import { google } from '../../src/social-providers'
import { MockProvider } from '../fixtures/mock-provider'
import { oauthAuth } from '../fixtures/oauth-auth'

const EXPIRES = new Date('2030-01-01T00:00:00.000Z')

async function setup() {
  const provider = google({ clientId: 'client-id', clientSecret: 'client-secret' })
  const mock = new MockProvider({
    authorization: 'https://p.example/a',
    token: 'https://p.example/t',
  })
  const { auth } = oauthAuth([provider], mock)
  const context = await auth.$context
  const signIn = (idToken: string): ProviderSignIn => ({
    provider,
    profile: {
      id: '7',
      email: 'ada@example.com',
      emailVerified: true,
      name: 'Ada',
      image: undefined,
      raw: { private: 'profile' },
    },
    tokens: {
      accessToken: 'at-1',
      refreshToken: 'rt-1',
      idToken,
      accessTokenExpiresAt: EXPIRES,
      refreshTokenExpiresAt: undefined,
      scopes: ['openid'],
      tokenType: 'Bearer',
      raw: { private: 'tokens' },
    },
  })
  const at = (ms: number) => ({ context: { ...context, now: () => new Date(ms) } })
  return { ctx: { context }, provider, signIn, at }
}

describe('a sealed provider proof', () => {
  it('brings back who signed in, with real dates and without raw answers', async () => {
    // Arrange
    const { ctx, provider, signIn } = await setup()

    // Act
    const sealed = await sealProviderProof(ctx, signIn('id-token'))
    const opened = await openProviderProof(ctx, sealed)

    // Assert
    expect(sealed).not.toContain('ada@example.com')
    expect(opened.provider).toBe(provider)
    expect(opened.profile).toMatchObject({ id: '7', email: 'ada@example.com', raw: {} })
    expect(opened.tokens).toMatchObject({ accessToken: 'at-1', idToken: 'id-token', raw: {} })
    expect(opened.tokens.accessTokenExpiresAt).toEqual(EXPIRES)
    expect(opened.tokens.refreshTokenExpiresAt).toBeUndefined()
  })

  it('leaves out an ID token too long for an app link', async () => {
    // Arrange
    const { ctx, signIn } = await setup()

    // Act
    const sealed = await sealProviderProof(ctx, signIn('x'.repeat(8000)))
    const opened = await openProviderProof(ctx, sealed)

    // Assert
    expect(sealed.length).toBeLessThanOrEqual(6000)
    expect(opened.tokens.idToken).toBeUndefined()
    expect(opened.tokens.accessToken).toBe('at-1')
  })

  it('is refused five minutes later, and when it was changed', async () => {
    // Arrange
    const { ctx, signIn, at } = await setup()
    const start = Date.now()
    const sealed = await sealProviderProof(at(start), signIn('id-token'))

    // Act
    const inTime = await openProviderProof(at(start + 299_000), sealed)
    const late = await openProviderProof(at(start + 300_000), sealed).catch((e: unknown) => e)
    const forged = await openProviderProof(ctx, 'not-a-proof').catch((e: unknown) => e)

    // Assert
    expect(inTime.profile.id).toBe('7')
    expect(late).toMatchObject({ code: 'INVALID_TOKEN' })
    expect(forged).toMatchObject({ code: 'INVALID_TOKEN' })
  })
})
