import type { FetchFn } from '@authward/core'

const b64 = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
const part = (value: unknown): string => b64(new TextEncoder().encode(JSON.stringify(value)))
const answer = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

/** A person at the identity provider. */
export interface IdpUser {
  readonly sub: string
  readonly email?: string
  readonly name?: string
  readonly [claim: string]: unknown
}

let next = 0

/**
 * An OpenID Connect identity provider behind a fake `fetch`: discovery, JWKS and a token
 * route that signs ES256 ID tokens with the nonce from the sign-in URL. Codes work once.
 */
export class FakeIdp {
  readonly issuer: string
  readonly kid: string = `kid-${++next}`
  readonly tokenRequests: { body: URLSearchParams; authorization: string | null }[] = []
  private readonly codes = new Map<string, { user: IdpUser; nonce: string | null }>()
  private keys: Promise<CryptoKeyPair> | undefined
  private lastUser: IdpUser | undefined
  /** Leaves the email out of ID tokens, so it comes from userinfo. */
  emailFromUserInfo = false
  /** Leaves this claim out of ID tokens, so it comes from userinfo. */
  claimFromUserInfo: string | undefined
  /** What discovery lists as the token endpoint's authentication methods. */
  tokenAuthMethods: string[] | undefined

  constructor(
    name = `idp${next}`,
    readonly clientId = 'acme-app',
    readonly withJwks = true,
  ) {
    this.issuer = `https://${name}.example`
  }

  private keyPair(): Promise<CryptoKeyPair> {
    this.keys ??= crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
      'sign',
      'verify',
    ]) as Promise<CryptoKeyPair>
    return this.keys
  }

  private async idToken(user: IdpUser, nonce: string | null): Promise<string> {
    const now = Math.floor(Date.now() / 1000)
    const claims = { iss: this.issuer, aud: this.clientId, iat: now, exp: now + 300, ...user }
    const input = `${part({ alg: 'ES256', kid: this.kid, typ: 'JWT' })}.${part(nonce ? { ...claims, nonce } : claims)}`
    const signature = await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      (await this.keyPair()).privateKey,
      new TextEncoder().encode(input),
    )
    return `${input}.${b64(new Uint8Array(signature))}`
  }

  private discovery(): Record<string, unknown> {
    return {
      issuer: this.issuer,
      authorization_endpoint: `${this.issuer}/authorize`,
      token_endpoint: `${this.issuer}/token`,
      ...(this.withJwks ? { jwks_uri: `${this.issuer}/jwks` } : {}),
      userinfo_endpoint: `${this.issuer}/userinfo`,
      id_token_signing_alg_values_supported: ['ES256'],
      ...(this.tokenAuthMethods
        ? { token_endpoint_auth_methods_supported: this.tokenAuthMethods }
        : {}),
    }
  }

  /** Handles a request to this provider, or returns `undefined` for other hosts. */
  async handle(url: string, init?: RequestInit): Promise<Response | undefined> {
    if (!url.startsWith(this.issuer)) return undefined
    if (url === `${this.issuer}/.well-known/openid-configuration`) return answer(this.discovery())
    if (url === `${this.issuer}/jwks`) {
      const jwk = await crypto.subtle.exportKey('jwk', (await this.keyPair()).publicKey)
      return answer({ keys: [{ ...jwk, kid: this.kid, alg: 'ES256', use: 'sig' }] })
    }
    if (url === `${this.issuer}/userinfo`) return answer(this.lastUser ?? {})
    if (url === `${this.issuer}/token`) {
      const body = new URLSearchParams(String(init?.body ?? ''))
      this.tokenRequests.push({
        body,
        authorization: new Headers(init?.headers).get('authorization'),
      })
      const grant = this.codes.get(body.get('code') ?? '')
      this.codes.delete(body.get('code') ?? '')
      if (!grant) return answer({ error: 'invalid_grant' }, 400)
      this.lastUser = grant.user
      const { email: _email, ...withoutEmail } = grant.user
      return answer({
        access_token: 'at',
        token_type: 'Bearer',
        expires_in: 300,
        id_token: await this.idToken(
          Object.fromEntries(
            Object.entries(this.emailFromUserInfo ? withoutEmail : grant.user).filter(
              ([claim]) => claim !== this.claimFromUserInfo,
            ),
          ) as unknown as IdpUser,
          grant.nonce,
        ),
      })
    }
    return answer({ error: 'not_found' }, 404)
  }

  /** The user signs in at the provider: answers the callback path to visit. */
  approve(authorizationURL: string, user: IdpUser): string {
    const url = new URL(authorizationURL)
    const code = `code-${crypto.randomUUID()}`
    this.codes.set(code, { user, nonce: url.searchParams.get('nonce') })
    const back = new URL(url.searchParams.get('redirect_uri') ?? '')
    back.searchParams.set('code', code)
    back.searchParams.set('state', url.searchParams.get('state') ?? '')
    return `${back.pathname}${back.search}`.replace('/api/auth', '')
  }
}

/** One `fetch` for several providers. */
export function idpFetch(...idps: FakeIdp[]): FetchFn {
  return async (input, init) => {
    for (const idp of idps) {
      const response = await idp.handle(String(input), init)
      if (response) return response
    }
    return answer({ error: 'unknown host' }, 404)
  }
}
