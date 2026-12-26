import { authUrl, claimOnce, type EndpointContext } from '@authward/core'
import { createLocalJWKSet, decodeJwt, jwtVerify } from 'jose'
import { isCanonicalCompactJwt } from '../canonical'
import { secretMatches } from '../secrets'
import { issuerOf } from '../settings'
import type { ResolvedJwt } from '../types'
import { findOidcClient, isConfidential } from './clients'
import type { OidcClientRow } from './rows'
import type { ResolvedOidc } from './types'

/** Signature algorithms a client may sign its assertion with. */
export const CLIENT_ASSERTION_ALGORITHMS: readonly string[] = ['ES256', 'EdDSA', 'RS256', 'PS256']
const ASSERTION_TYPE = 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer'
/** The longest an assertion may last, in seconds, and so how long its id is remembered. */
const ASSERTION_LIFETIME = 600
const MAX_ASSERTION_LENGTH = 8192
const MAX_CLAIM_LENGTH = 255
/** Permitted `typ` values (RFC 7523 / OAuth 2.1); rejects `at+jwt`, `dpop+jwt`, `secevent+jwt`, etc. */
const ALLOWED_ASSERTION_TYPS = new Set(['jwt', 'client-authentication+jwt'])

/** The form fields a client proves itself with. */
export interface ClientFields {
  readonly client_id?: string
  readonly client_secret?: string
  readonly client_assertion?: string
  readonly client_assertion_type?: string
}

/** The names of {@link ClientFields}, for reading a form. */
export const CLIENT_FIELDS = [
  'client_id',
  'client_secret',
  'client_assertion',
  'client_assertion_type',
] as const

type Proof =
  | { readonly kind: 'none'; readonly clientId: string }
  | { readonly kind: 'secret'; readonly clientId: string; readonly secret: string }
  | { readonly kind: 'assertion'; readonly clientId: string; readonly assertion: string }

function decode(value: string): string | null {
  try {
    return decodeURIComponent(value.replace(/\+/g, ' '))
  } catch {
    return null
  }
}

/** The id and secret from `Authorization: Basic`, form-decoded as RFC 6749 §2.3.1 asks. */
function fromBasic(header: string): Proof | null {
  const match = /^Basic ([A-Za-z0-9+/=]+)$/i.exec(header)
  if (!match?.[1]) return null
  let text: string
  try {
    text = atob(match[1])
  } catch {
    return null
  }
  const colon = text.indexOf(':')
  if (colon < 1) return null
  const clientId = decode(text.slice(0, colon))
  const secret = decode(text.slice(colon + 1))
  return clientId && secret ? { kind: 'secret', clientId, secret } : null
}

function isShortString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= MAX_CLAIM_LENGTH
}

function fromAssertion(fields: ClientFields): Proof | null {
  const { client_assertion: assertion, client_assertion_type: type } = fields
  if (!assertion || type !== ASSERTION_TYPE) return null
  if (assertion.length > MAX_ASSERTION_LENGTH || !isCanonicalCompactJwt(assertion)) return null
  try {
    const clientId = decodeJwt(assertion).sub
    return isShortString(clientId) ? { kind: 'assertion', clientId, assertion } : null
  } catch {
    return null
  }
}

/**
 * How the client says who it is: `client_secret_basic`, `client_secret_post`,
 * `private_key_jwt`, or a public client's bare `client_id`. Using two methods at once is
 * refused (RFC 6749 §2.3).
 */
function readProof(authorization: string | null, fields: ClientFields): Proof | null {
  const asserted = Boolean(fields.client_assertion || fields.client_assertion_type)
  const used = [authorization !== null, Boolean(fields.client_secret), asserted]
  if (used.filter(Boolean).length > 1) return null
  let proof: Proof | null = null
  if (authorization !== null) proof = fromBasic(authorization)
  else if (asserted) proof = fromAssertion(fields)
  else if (fields.client_id && fields.client_secret)
    proof = { kind: 'secret', clientId: fields.client_id, secret: fields.client_secret }
  else if (fields.client_id) proof = { kind: 'none', clientId: fields.client_id }
  return proof && (!fields.client_id || fields.client_id === proof.clientId) ? proof : null
}

type Ctx = Pick<EndpointContext, 'context' | 'headers' | 'request' | 'path'>

/** Whether the assertion is signed by the client, meant for this endpoint and new (RFC 7523). */
async function assertionHolds(
  ctx: Ctx,
  jwt: ResolvedJwt,
  client: OidcClientRow,
  assertion: string,
): Promise<boolean> {
  if (!client.jwks) return false
  const { context } = ctx
  const now = context.now()
  try {
    const { payload, protectedHeader } = await jwtVerify(
      assertion,
      createLocalJWKSet(client.jwks),
      {
        issuer: client.clientId,
        subject: client.clientId,
        audience: [issuerOf(jwt, context), authUrl(ctx, ctx.path)],
        algorithms: [...CLIENT_ASSERTION_ALGORITHMS],
        requiredClaims: ['exp', 'jti'],
        currentDate: now,
      },
    )
    if (
      protectedHeader.typ !== undefined &&
      !ALLOWED_ASSERTION_TYPS.has(protectedHeader.typ.toLowerCase())
    )
      return false
    if (!isShortString(payload.jti)) return false
    const left = (payload.exp ?? 0) - Math.floor(now.getTime() / 1000)
    if (left > ASSERTION_LIFETIME) return false
    const id = `${client.clientId}:${payload.jti}`
    return await claimOnce(context, 'oidc-client-assertion', id, ASSERTION_LIFETIME)
  } catch {
    return false
  }
}

/**
 * The client that sent this request, when its proof holds. A confidential client must prove
 * itself; a public client must not send a secret. Unknown clients and wrong secrets look the
 * same.
 */
export async function authenticateOidcClient(
  ctx: Ctx,
  jwt: ResolvedJwt,
  settings: ResolvedOidc,
  fields: ClientFields,
): Promise<OidcClientRow | null> {
  const proof = readProof(ctx.headers.get('authorization'), fields)
  if (!proof) return null
  const client = await findOidcClient(ctx.context, settings, proof.clientId)
  if (proof.kind === 'secret')
    return (await secretMatches(client, proof.secret, ctx.context.now())) ? client : null
  if (!client) return null
  if (proof.kind === 'none') return isConfidential(client) ? null : client
  return (await assertionHolds(ctx, jwt, client, proof.assertion)) ? client : null
}
