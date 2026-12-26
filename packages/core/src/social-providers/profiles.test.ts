import { describe, expect, it } from 'vitest'
import type { OAuthProvider, ProfileInput } from '../oauth/types'
import { discord, facebook, github, gitlab, google, microsoft, slack, x } from './index'

const secrets = { clientId: 'id', clientSecret: 'secret' }
const TENANT = '9188040d-6c67-4c5b-b112-36a304b66dad'

function input(routes: Record<string, unknown>, claims?: Record<string, unknown>): ProfileInput {
  return {
    tokens: {
      accessToken: 'at',
      refreshToken: undefined,
      idToken: undefined,
      accessTokenExpiresAt: undefined,
      refreshTokenExpiresAt: undefined,
      scopes: [],
      tokenType: 'Bearer',
      raw: {},
    },
    claims: claims as never,
    getJson: async (url) => {
      if (!(url in routes)) throw new Error(`unexpected ${url}`)
      return routes[url]
    },
  }
}

const profileOf = (provider: OAuthProvider, routes: Record<string, unknown>, claims?: object) =>
  provider.getProfile(input(routes, claims as Record<string, unknown>))

describe('built-in provider profiles', () => {
  it('GitHub keeps the primary email unverified when GitHub has not verified it', async () => {
    // Arrange
    const routes = {
      'https://api.github.com/user': { id: 5, login: 'ada', email: 'public@example.com' },
      'https://api.github.com/user/emails': [{ email: 'ada@example.com', primary: true }],
    }

    // Act
    const profile = await profileOf(github(secrets), routes)

    // Assert
    expect(profile).toMatchObject({
      id: '5',
      email: 'ada@example.com',
      emailVerified: false,
      name: 'ada',
    })
  })

  it('GitHub falls back to the public email when the email list is not allowed', async () => {
    // Arrange
    const routes = { 'https://api.github.com/user': { id: 5, email: 'public@example.com' } }

    // Act
    const profile = await profileOf(github(secrets), routes)

    // Assert
    expect(profile).toMatchObject({ email: 'public@example.com', emailVerified: false })
  })

  it('Microsoft uses preferred_username only when it is an email, and xms_edov for verified', async () => {
    // Arrange
    const provider = microsoft(secrets)
    const base = { sub: 's', tid: TENANT }

    // Act
    const upn = await profileOf(provider, {}, { ...base, preferred_username: 'ada@contoso.com' })
    const handle = await profileOf(provider, {}, { ...base, preferred_username: 'ada' })
    const verified = await profileOf(provider, {}, { ...base, email: 'a@b.c', xms_edov: true })

    // Assert
    expect(upn).toMatchObject({ email: 'ada@contoso.com', emailVerified: false })
    expect(handle.email).toBeUndefined()
    expect(verified.emailVerified).toBe(true)
  })

  it('Microsoft accepts only the issuer of the token tenant, and the configured tenant', () => {
    // Arrange
    const iss = `https://login.microsoftonline.com/${TENANT}/v2.0`
    const shared = microsoft(secrets).endpoints
    const pinned = microsoft({
      ...secrets,
      tenantId: 'aaaaaaaa-6c67-4c5b-b112-36a304b66dad',
    }).endpoints
    const check = (endpoints: typeof shared, claims: Record<string, unknown>) =>
      typeof endpoints !== 'function' && typeof endpoints.issuer === 'function'
        ? endpoints.issuer(iss, claims as never)
        : undefined

    // Act
    const results = [
      check(shared, { tid: TENANT }),
      check(shared, { tid: 'other' }),
      check(pinned, { tid: TENANT }),
    ]

    // Assert
    expect(results).toEqual([true, false, false])
  })

  it('X treats only a confirmed email as verified, and names come from the username', async () => {
    // Arrange
    const url = 'https://api.x.com/2/users/me?user.fields=profile_image_url,confirmed_email'

    // Act
    const profile = await profileOf(x(secrets), { [url]: { data: { id: '9', username: 'ada' } } })

    // Assert
    expect(profile).toMatchObject({ id: '9', name: 'ada', emailVerified: false })
    expect(profile.email).toBeUndefined()
  })

  it('Discord uses the username and no avatar when they are missing', async () => {
    // Arrange
    const url = 'https://discord.com/api/users/@me'

    // Act
    const profile = await profileOf(discord(secrets), { [url]: { id: '3', username: 'ada' } })

    // Assert
    expect(profile).toMatchObject({ id: '3', name: 'ada', emailVerified: false })
    expect(profile.image).toBeUndefined()
  })

  it('Facebook never calls an email verified', async () => {
    // Arrange
    const url = 'https://graph.facebook.com/v20.0/me?fields=id,name,email,picture'

    // Act
    const profile = await profileOf(facebook({ ...secrets, version: 'v20.0' }), {
      [url]: { id: '1', email: 'a@b.c' },
    })

    // Assert
    expect(profile.emailVerified).toBe(false)
  })

  it('reads userinfo when an OpenID provider sent no ID token', async () => {
    // Arrange
    const routes = {
      'https://openidconnect.googleapis.com/v1/userinfo': {
        sub: 'g',
        email: 'a@b.c',
        email_verified: 'true',
      },
      'https://gitlab.example/oauth/userinfo': { sub: 'l' },
      'https://slack.com/api/openid.connect.userInfo': { sub: 's' },
    }

    // Act
    const profiles = await Promise.all([
      profileOf(google(secrets), routes),
      profileOf(gitlab({ ...secrets, issuer: 'https://gitlab.example/' }), routes),
      profileOf(slack(secrets), routes),
    ])

    // Assert
    expect(profiles.map((p) => p.id)).toEqual(['g', 'l', 's'])
    expect(profiles[0]?.emailVerified).toBe(true)
  })

  it('refuses a profile without a subject', async () => {
    // Arrange
    const routes = { 'https://openidconnect.googleapis.com/v1/userinfo': { email: 'a@b.c' } }

    // Act
    const result = profileOf(google(secrets), routes)

    // Assert
    await expect(result).rejects.toMatchObject({ code: 'USER_INFO_FAILED' })
  })

  it('lets the app override authorization values such as prompt', () => {
    // Arrange
    const provider = google({
      ...secrets,
      prompt: 'consent',
      authorizationParams: { prompt: 'none' },
    })

    // Act
    const params = provider.authorizationParams

    // Assert
    expect(params).toMatchObject({ prompt: 'none' })
  })
})
