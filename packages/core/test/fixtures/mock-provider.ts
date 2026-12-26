import { bytesToBase64Url, utf8ToBytes } from '../../src/crypto/encoding'

/** A user at the mock provider. */
export interface MockUser {
  readonly sub: string
  readonly email?: string
  readonly emailVerified?: boolean
  readonly name?: string
  readonly extraClaims?: Readonly<Record<string, unknown>>
}

/** Where one provider's routes live and what they answer. */
export interface MockRoutes {
  readonly authorization: string
  readonly token: string
  readonly jwks?: string
  /** The `iss` put in ID tokens. */
  readonly issuer?: string
  /** `false` for a provider that must not be sent PKCE. The mock then refuses it. */
  readonly pkce?: boolean
  /** The client id parameter's name. Default `client_id`. */
  readonly clientIdParam?: string
  /** The token body the provider reads. Default `form`. */
  readonly tokenFormat?: 'form' | 'json'
  /** Fields added to the token answer, such as Notion's `owner`. */
  readonly tokenExtra?: (user: MockUser) => Readonly<Record<string, unknown>>
  /** Extra JSON routes, such as userinfo, built from the signed-in user. */
  readonly json?: Readonly<Record<string, (user: MockUser) => unknown>>
}

export interface Grant {
  readonly user: MockUser
  readonly clientId: string
  readonly redirectURI: string
  readonly challenge: string
  readonly nonce: string | undefined
  used: boolean
}

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

const sha256 = async (value: string): Promise<string> =>
  bytesToBase64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', utf8ToBytes(value))))

const part = (value: unknown): string => bytesToBase64Url(utf8ToBytes(JSON.stringify(value)))

/**
 * An OAuth 2.0 and OpenID Connect provider that runs in the test, behind a fake `fetch`.
 * It checks what a real provider checks: the client, the redirect URI, PKCE S256 and that
 * each code works once. ID tokens are signed with a fresh ES256 key.
 */
export class MockProvider {
  readonly grants: Map<string, Grant> = new Map()
  readonly requests: { url: string; body: URLSearchParams | null; headers: Headers }[] = []
  kid: string = 'key-1'
  /** Changes the next ID token, to test rejected tokens. */
  tamper: ((claims: Record<string, unknown>) => Record<string, unknown>) | undefined
  private keys: CryptoKeyPair | undefined
  private tokens = new Map<string, MockUser>()

  constructor(
    readonly routes: MockRoutes,
    readonly clientId = 'client-id',
    readonly clientSecret = 'client-secret',
  ) {}

  private get idParam(): string {
    return this.routes.clientIdParam ?? 'client_id'
  }

  /** The token request's fields, when they came in the format this provider reads. */
  private readBody(init: RequestInit, headers: Headers, url: string): URLSearchParams | null {
    if (init.body instanceof URLSearchParams) {
      const wrong = url === this.routes.token && this.routes.tokenFormat === 'json'
      return wrong ? null : init.body
    }
    const json = headers.get('content-type') === 'application/json'
    if (!json || typeof init.body !== 'string' || this.routes.tokenFormat !== 'json') return null
    return new URLSearchParams(JSON.parse(init.body) as Record<string, string>)
  }

  private async keyPair(): Promise<CryptoKeyPair> {
    this.keys ??= await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
      'sign',
      'verify',
    ])
    return this.keys
  }

  /** Rotates the signing key, as providers do. */
  rotateKey(kid: string): void {
    this.keys = undefined
    this.kid = kid
  }

  /** Signs an ID token with the provider's key. */
  async signIdToken(claims: Record<string, unknown>): Promise<string> {
    const input = `${part({ alg: 'ES256', kid: this.kid, typ: 'JWT' })}.${part(claims)}`
    const signature = await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      (await this.keyPair()).privateKey,
      utf8ToBytes(input),
    )
    return `${input}.${bytesToBase64Url(new Uint8Array(signature))}`
  }

  /**
   * The user approves at the provider. Returns the callback URL the provider redirects to.
   * @throws when the authorization URL is not what a strict provider accepts
   */
  async approve(authorizationURL: string, user: MockUser): Promise<URL> {
    const url = new URL(authorizationURL)
    const params = url.searchParams
    if (`${url.origin}${url.pathname}` !== this.routes.authorization)
      throw new Error(`unexpected authorization URL ${url}`)
    if (params.get(this.idParam) !== this.clientId) throw new Error(`wrong ${this.idParam}`)
    if (this.routes.pkce === false && params.has('code_challenge'))
      throw new Error('PKCE is not supported')
    if (this.routes.pkce !== false && params.get('code_challenge_method') !== 'S256')
      throw new Error('PKCE S256 is required')
    const code = `code-${this.grants.size + 1}`
    this.grants.set(code, {
      user,
      clientId: this.clientId,
      redirectURI: params.get('redirect_uri') ?? '',
      challenge: params.get('code_challenge') ?? '',
      nonce: params.get('nonce') ?? undefined,
      used: false,
    })
    const back = new URL(params.get('redirect_uri') ?? '')
    back.searchParams.set('code', code)
    back.searchParams.set('state', params.get('state') ?? '')
    return back
  }

  private clientOf(body: URLSearchParams, headers: Headers): [string | null, string | null] {
    const basic = headers.get('authorization')
    if (basic?.startsWith('Basic ')) {
      const [id, secret] = atob(basic.slice(6)).split(':').map(decodeURIComponent)
      return [id ?? null, secret ?? null]
    }
    return [body.get(this.idParam), body.get('client_secret')]
  }

  private async issue(user: MockUser, nonce: string | undefined): Promise<Response> {
    const accessToken = `at-${crypto.randomUUID()}`
    this.tokens.set(accessToken, user)
    const now = Math.floor(Date.now() / 1000)
    const body: Record<string, unknown> = {
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: 3600,
      refresh_token: `rt-${user.sub}`,
      scope: 'openid email profile',
      ...this.routes.tokenExtra?.(user),
    }
    if (this.routes.jwks) {
      let claims: Record<string, unknown> = {
        iss: this.routes.issuer,
        sub: user.sub,
        aud: this.clientId,
        exp: now + 600,
        iat: now,
        ...(nonce ? { nonce } : {}),
        ...(user.email ? { email: user.email, email_verified: user.emailVerified ?? false } : {}),
        ...(user.name ? { name: user.name } : {}),
        ...user.extraClaims,
      }
      if (this.tamper) claims = this.tamper(claims)
      body.id_token = await this.signIdToken(claims)
    }
    return json(body)
  }

  private async token(body: URLSearchParams, headers: Headers): Promise<Response> {
    const [id, secret] = this.clientOf(body, headers)
    if (id !== this.clientId || secret !== this.clientSecret)
      return json({ error: 'invalid_client' }, 401)
    if (body.get('grant_type') === 'refresh_token') {
      const sub = body.get('refresh_token')?.replace(/^rt-/, '')
      return sub ? this.issue({ sub }, undefined) : json({ error: 'invalid_grant' }, 400)
    }
    const grant = this.grants.get(body.get('code') ?? '')
    const verifier = body.get('code_verifier')
    const proven =
      this.routes.pkce === false
        ? verifier === null
        : grant?.challenge === (await sha256(verifier ?? ''))
    const valid = grant && !grant.used && grant.redirectURI === body.get('redirect_uri') && proven
    if (!grant || !valid) return json({ error: 'invalid_grant' }, 400)
    grant.used = true
    return this.issue(grant.user, grant.nonce)
  }

  /** The `fetch` to pass as `advanced.fetch`. */
  readonly fetch = async (
    input: string | URL | Request,
    init: RequestInit = {},
  ): Promise<Response> => {
    const url = new URL(input instanceof Request ? input.url : input)
    const headers = new Headers(init.headers)
    const path = `${url.origin}${url.pathname}`
    const body = this.readBody(init, headers, path)
    this.requests.push({ url: url.toString(), body, headers })
    if (path === this.routes.token && body) return this.token(body, headers)
    if (path === this.routes.jwks) {
      const jwk = await crypto.subtle.exportKey('jwk', (await this.keyPair()).publicKey)
      return json({ keys: [{ ...jwk, kid: this.kid, alg: 'ES256', use: 'sig' }] })
    }
    const route = this.routes.json?.[url.toString()] ?? this.routes.json?.[path]
    const user = this.tokens.get(headers.get('authorization')?.replace(/^Bearer /, '') ?? '')
    if (route && user) return json(route(user))
    if (route) return json({ error: 'invalid_token' }, 401)
    return json({ error: 'not_found' }, 404)
  }
}
