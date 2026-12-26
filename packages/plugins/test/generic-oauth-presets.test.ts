import type { FetchFn, OAuthProvider, ProfileInput } from '@authward/core'
import { describe, expect, it } from 'vitest'
import {
  auth0,
  authentik,
  cognitoOidc,
  entraId,
  type GenericOAuthConfig,
  genericOAuth,
  keycloak,
  okta,
  oneLogin,
  pingOne,
  zitadel,
} from '../src/generic-oauth/index'

const client = { clientId: 'app', clientSecret: 's' }
const TENANT = 'aaaaaaaa-6c67-4c5b-b112-36a304b66dad'
const email = 'ada@example.com'

function providerOf(config: GenericOAuthConfig): OAuthProvider {
  const [provider] = genericOAuth({ config: [config] }).socialProviders ?? []
  if (!provider) throw new Error('no provider')
  return provider
}

/** Resolves the endpoints from a discovery document that names `issuer`. */
async function discover(config: GenericOAuthConfig, issuer: string) {
  const provider = providerOf(config)
  const urls: string[] = []
  const fetch: FetchFn = async (input) => {
    urls.push(String(input))
    return Response.json({
      issuer,
      authorization_endpoint: 'https://idp.example/auth',
      token_endpoint: 'https://idp.example/token',
      userinfo_endpoint: 'https://idp.example/userinfo',
      jwks_uri: 'https://idp.example/keys',
      revocation_endpoint: 'https://idp.example/revoke',
    })
  }
  const { endpoints } = provider
  if (typeof endpoints !== 'function') throw new Error('expected discovery')
  return { provider, urls, endpoints: await endpoints(fetch) }
}

const profileOf = (provider: OAuthProvider, claims: Record<string, unknown>, info: unknown = {}) =>
  provider.getProfile({
    tokens: { accessToken: 'at' },
    claims,
    getJson: async () => info,
  } as unknown as ProfileInput)

describe('presets', () => {
  it.each([
    ['auth0', auth0({ ...client, domain: 'acme.auth0.com' }), 'https://acme.auth0.com/'],
    ['okta', okta({ ...client, domain: 'https://acme.okta.com' }), 'https://acme.okta.com'],
    [
      'okta',
      okta({ ...client, domain: 'acme.okta.com', authorizationServerId: 'default' }),
      'https://acme.okta.com/oauth2/default',
    ],
    [
      'keycloak',
      keycloak({ ...client, domain: 'id.example.com', realm: 'main' }),
      'https://id.example.com/realms/main',
    ],
    [
      'entra-id',
      entraId({ ...client, tenantId: TENANT }),
      `https://login.microsoftonline.com/${TENANT}/v2.0`,
    ],
    [
      'cognito-oidc',
      cognitoOidc({ ...client, userPoolId: 'eu-west-1_Ab1' }),
      'https://cognito-idp.eu-west-1.amazonaws.com/eu-west-1_Ab1',
    ],
    [
      'authentik',
      authentik({ ...client, domain: 'sso.example.com', application: 'shop' }),
      'https://sso.example.com/application/o/shop/',
    ],
    ['zitadel', zitadel({ ...client, domain: 'acme.zitadel.cloud' }), 'https://acme.zitadel.cloud'],
    [
      'onelogin',
      oneLogin({ ...client, domain: 'acme.onelogin.com' }),
      'https://acme.onelogin.com/oidc/2',
    ],
    [
      'pingone',
      pingOne({ ...client, environmentId: TENANT }),
      `https://auth.pingone.com/${TENANT}/as`,
    ],
  ])('%s finds its endpoints for its issuer', async (id, config, issuer) => {
    // Act
    const { provider, urls, endpoints } = await discover(config, issuer)

    // Assert
    expect(provider).toMatchObject({ id, clientId: 'app', oidc: true })
    expect(urls).toEqual([`${issuer.replace(/\/$/, '')}/.well-known/openid-configuration`])
    expect(endpoints).toMatchObject({ issuer, revocation: 'https://idp.example/revoke' })
  })

  it('refuses a document from another issuer', async () => {
    // Act
    const result = discover(auth0({ ...client, domain: 'acme.auth0.com' }), 'https://evil.example')

    // Assert
    await expect(result).rejects.toThrow('issuer')
  })

  it('keeps the options, id and name the app gives', () => {
    // Act
    const config = okta({
      ...client,
      domain: 'acme.okta.com',
      providerId: 'staff',
      name: 'Staff',
      scopes: ['groups'],
      pkce: false,
    })

    // Assert
    expect(config).toMatchObject({ providerId: 'staff', name: 'Staff', pkce: false })
    expect(config).not.toHaveProperty('domain')
    expect(providerOf(config)).toMatchObject({ id: 'staff', scopes: ['groups'], pkce: false })
  })

  it.each([
    'http://acme.auth0.com',
    'https://acme.auth0.com/path',
    'https://user:pw@acme.auth0.com',
    'acme.auth0.com?x=1',
    'acme.auth0.com#x',
    '',
  ])('refuses the domain %j', (domain) => {
    // Arrange
    const makers = [auth0, okta, zitadel, oneLogin]

    // Act & Assert
    for (const make of makers) expect(() => make({ ...client, domain })).toThrow('domain')
  })

  it.each([
    ['realm', () => keycloak({ ...client, domain: 'a.example', realm: 'a/../b' })],
    ['realm', () => keycloak({ ...client, domain: 'a.example', realm: '..' })],
    ['application', () => authentik({ ...client, domain: 'a.example', application: '' })],
    ['tenantId', () => entraId({ ...client, tenantId: 'common' })],
    ['userPoolId', () => cognitoOidc({ ...client, userPoolId: 'x.evil.example/_a' })],
    ['environmentId', () => pingOne({ ...client, environmentId: 'a?b' })],
  ])('refuses a bad %s (%#)', (option, make) => {
    // Act & Assert
    expect(make).toThrow(option)
  })
})

describe('whether a preset email is verified', () => {
  it.each([
    [{ email_verified: true }, false],
    [{ xms_edov: true }, true],
    [{ xms_edov: 'true' }, true],
    [{ xms_edov: false, email_verified: true }, false],
  ])('Entra ID with %j gives %s', async (claims, expected) => {
    // Arrange
    const provider = providerOf(entraId({ ...client, tenantId: TENANT }))

    // Act
    const profile = await profileOf(provider, { sub: '1', email, ...claims })

    // Assert
    expect(profile).toMatchObject({ email, emailVerified: expected })
  })

  it('authentik is believed only when the app says so', async () => {
    // Arrange
    const options = { ...client, domain: 'a.example', application: 'shop' }
    const claims = { sub: '1', email, email_verified: true }

    // Act
    const normal = await profileOf(providerOf(authentik(options)), claims)
    const trusted = await profileOf(
      providerOf(authentik({ ...options, trustEmailVerified: true })),
      claims,
    )

    // Assert
    expect([normal.emailVerified, trusted.emailVerified]).toEqual([false, true])
  })
})

describe('genericOAuth provider options', () => {
  const manual = {
    ...client,
    providerId: 'corp',
    authorizationUrl: 'https://idp.example/auth',
    tokenUrl: 'https://idp.example/token',
    userInfoUrl: 'https://idp.example/userinfo',
  }

  it('passes the request switches and the revocation URL through', () => {
    // Act
    const provider = providerOf({
      ...manual,
      pkce: false,
      clientIdParam: 'client_key',
      tokenFormat: 'json',
      revocationUrl: 'https://idp.example/revoke',
    })

    // Assert
    expect(provider).toMatchObject({
      pkce: false,
      clientIdParam: 'client_key',
      tokenFormat: 'json',
    })
    expect(provider.endpoints).toMatchObject({ revocation: 'https://idp.example/revoke' })
  })

  it.each([
    ['1', email],
    ['2', undefined],
  ])('takes a missing email from userinfo about sub %s: %s', async (sub, expected) => {
    // Arrange
    const provider = providerOf(manual)

    // Act
    const profile = await profileOf(provider, { sub: '1' }, { sub, email, email_verified: true })

    // Assert
    expect(profile.id).toBe('1')
    expect(profile.email).toBe(expected)
    expect(profile.emailVerified).toBe(expected !== undefined)
  })
})
