import { createAuth, type FetchFn } from '@authward/core'
import { memoryAdapter } from '@authward/memory'
import { organization, sso } from '@authward/plugins'
import { describe, expect, it } from 'vitest'
import { type AuthSessionBrowser, createExpoClient, memoryTokens } from '../src/index'
import { expo } from '../src/server'
import { APP_LINK, BASE, expoAuth, jarFetch, location, SECRET, SystemBrowser } from './harness'

const IDP = 'https://idp.example'
const answer = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })

const encode = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
const part = (value: unknown) => encode(new TextEncoder().encode(JSON.stringify(value)))
const keys = crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
  'sign',
  'verify',
]) as Promise<CryptoKeyPair>
/** The nonce of the sign-in the browser is on, which the ID token must repeat. */
let nonce = ''

async function idToken(): Promise<string> {
  const iat = Math.floor(Date.now() / 1000)
  const claims = { iss: IDP, aud: 'app', sub: 'ada', email: 'ada@acme.com', name: 'Ada', nonce }
  const input = `${part({ alg: 'ES256', kid: 'k1' })}.${part({ ...claims, iat, exp: iat + 300 })}`
  const { privateKey } = await keys
  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    privateKey,
    new TextEncoder().encode(input),
  )
  return `${input}.${encode(new Uint8Array(signature))}`
}

/** An identity provider that signs everyone in as Ada of acme.com. */
const idp: FetchFn = async (input) => {
  const url = String(input)
  if (url === `${IDP}/.well-known/openid-configuration`)
    return answer({
      issuer: IDP,
      authorization_endpoint: `${IDP}/authorize`,
      token_endpoint: `${IDP}/token`,
      jwks_uri: `${IDP}/jwks`,
      id_token_signing_alg_values_supported: ['ES256'],
    })
  if (url === `${IDP}/jwks`) {
    const jwk = await crypto.subtle.exportKey('jwk', (await keys).publicKey)
    return answer({ keys: [{ ...jwk, kid: 'k1', alg: 'ES256', use: 'sig' }] })
  }
  return answer({ access_token: 'at', token_type: 'Bearer', id_token: await idToken() })
}

const txt = new Map<string, string[]>()

/** A server with organizations, SSO and the Expo plugin, typed with their routes. */
function ssoServer() {
  return createAuth({
    secret: SECRET,
    database: memoryAdapter(),
    baseURL: BASE,
    session: { bearer: true },
    advanced: { fetch: idp, ipAddressHeaders: ['x-real-ip'] },
    plugins: [
      organization(),
      sso({
        resolveTxt: async (name) => txt.get(name) ?? [],
        resolveHost: async () => ['93.184.215.14'],
      }),
      expo({ schemes: ['myapp'] }),
    ],
  })
}

function client(auth: Pick<ReturnType<typeof expoAuth>['auth'], 'handler'>, opened: string[] = []) {
  const system = new SystemBrowser(auth)
  const browser: AuthSessionBrowser = {
    async openAuthSessionAsync(url) {
      opened.push(url)
      const at = new URL(location(await system.open(url)))
      nonce = at.searchParams.get('nonce') ?? ''
      const back = new URL(at.searchParams.get('redirect_uri') ?? '')
      back.searchParams.set('state', at.searchParams.get('state') ?? '')
      back.searchParams.set('code', 'idp-code')
      return {
        type: 'success',
        url: location(await system.open(location(await system.open(back.toString())))),
      }
    },
  }
  return createExpoClient({
    baseURL: BASE,
    tokens: memoryTokens(),
    callbackURL: APP_LINK,
    browser,
    fetch: jarFetch(auth).fetch,
  })
}

describe('expo.signInSso', () => {
  it('signs in through the connection of a work email, keeping the email out of the address', async () => {
    // Arrange
    const auth = ssoServer()
    const context = await auth.$context
    const row = await context.store.create<{ id: string }>('organization', {
      name: 'Acme',
      slug: 'acme',
    })
    const organizationId = row?.id ?? ''
    const { api } = auth
    const claim = await api.createSsoDomain({ body: { organizationId, domain: 'acme.com' } })
    txt.set(claim.record.name, [claim.record.value])
    await api.verifySsoDomain({ body: { organizationId, domain: 'acme.com' } })
    await api.createSsoConnection({
      body: { organizationId, providerId: 'acme', name: 'Acme', issuer: IDP, clientId: 'app' },
    })
    const opened: string[] = []

    // Act
    const result = await client(auth, opened).expo.signInSso<{ user: { email: string } }>(
      'ada@acme.com',
    )

    // Assert
    expect(result.error).toBeNull()
    expect(result.data?.user.email).toBe('ada@acme.com')
    expect(decodeURIComponent(opened[0] ?? '')).not.toContain('acme.com')
  })

  it('refuses /expo/authorize for SSO when the plugin is missing', async () => {
    // Arrange
    const { auth } = expoAuth()
    const started = await auth.handler(
      new Request(`${BASE}/api/auth/expo/flow`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: BASE },
        body: JSON.stringify({ callback: APP_LINK, challenge: 'c'.repeat(43), ssoEmail: 'a@b.co' }),
      }),
    )
    const { flow } = (await started.json()) as { flow: string }

    // Act
    const response = await auth.handler(
      new Request(`${BASE}/api/auth/expo/authorize?${new URLSearchParams({ flow })}`),
    )

    // Assert
    expect(((await response.json()) as { code: string }).code).toBe('FEATURE_DISABLED')
  })
})
