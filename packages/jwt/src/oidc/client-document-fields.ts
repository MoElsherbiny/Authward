import type { JSONWebKeySet } from 'jose'
import { z } from 'zod'
import { isAllowedRedirectURI } from './redirect-uri'

/** What the provider takes from a Client ID Metadata Document. */
export interface ClientDocument {
  readonly name: string
  readonly redirectURIs: readonly string[]
  readonly scopes: readonly string[]
  /** The client's public keys, the URL they are at, or `null` for a public client. */
  readonly keys: JSONWebKeySet | string | null
}

const jwksSchema = z.object({ keys: z.array(z.record(z.string(), z.unknown())).min(1).max(10) })
const text = z.string().max(2000)
const document = z.object({
  client_id: text,
  client_name: z.string().trim().min(1).max(100),
  redirect_uris: z.array(text).min(1).max(20),
  scope: text.optional(),
  grant_types: z.array(text).optional(),
  response_types: z.array(text).optional(),
  token_endpoint_auth_method: text.optional(),
  token_endpoint_auth_methods_supported: z.array(text).optional(),
  jwks: jwksSchema.optional(),
  jwks_uri: text.optional(),
  client_secret: z.undefined().optional(),
  client_secret_expires_at: z.undefined().optional(),
})
type Fields = z.infer<typeof document>

/** Private members of a key. A document that shows one has given the key away. */
const PRIVATE_MEMBERS = ['d', 'p', 'q', 'dp', 'dq', 'qi', 'k', 'oth']
/** Asymmetric public key types accepted for `private_key_jwt`. */
const PUBLIC_KEY_TYPES = new Set(['EC', 'RSA', 'OKP'])

/**
 * Checks a JWKS object (inline or fetched from `jwks_uri`): 1 to 10 asymmetric public keys,
 * with no private key members. Returns a clean copy with only validated public keys, or `null`.
 */
export function parsePublicJwks(body: unknown): JSONWebKeySet | null {
  const parsed = jwksSchema.safeParse(body)
  if (!parsed.success) return null
  const clean: Record<string, unknown>[] = []
  for (const key of parsed.data.keys) {
    if (typeof key.kty !== 'string' || !PUBLIC_KEY_TYPES.has(key.kty)) return null
    if (PRIVATE_MEMBERS.some((member) => member in key)) return null
    const copy: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(key)) if (!PRIVATE_MEMBERS.includes(k)) copy[k] = v
    clean.push(copy)
  }
  return { keys: clean } as unknown as JSONWebKeySet
}

/** The keys to check the client with, `null` for a public client, or `undefined` when refused. */
function authOf(fields: Fields): ClientDocument['keys'] | undefined {
  const single = fields.token_endpoint_auth_method
  const methods = fields.token_endpoint_auth_methods_supported ?? [single ?? 'none']
  if (methods.some((method) => method.startsWith('client_secret_'))) return undefined
  // The stronger method wins when the client offers both.
  if (!methods.includes('private_key_jwt')) return methods.includes('none') ? null : undefined
  if ((fields.jwks === undefined) === (fields.jwks_uri === undefined)) return undefined
  if (fields.jwks_uri !== undefined) return fields.jwks_uri
  return parsePublicJwks(fields.jwks) ?? undefined
}

/** The scopes the client may ask for: what it lists, or everything these apps may have. */
function scopesOf(fields: Fields, allowed: ReadonlySet<string>): string[] {
  const listed = fields.scope?.split(' ').filter(Boolean)
  const scopes = [...allowed].filter((scope) => !listed || listed.includes(scope))
  const refreshes = fields.grant_types?.includes('refresh_token') ?? false
  return refreshes ? scopes : scopes.filter((scope) => scope !== 'offline_access')
}

/**
 * Reads a metadata document fetched from `url`. Its `client_id` must be that URL to the
 * letter, it may hold no secret, and it must be able to use the code flow.
 * @returns `null` when any of that fails
 */
export function readClientDocument(
  body: unknown,
  url: string,
  allowed: ReadonlySet<string>,
  appSchemes: ReadonlySet<string>,
): ClientDocument | null {
  const parsed = document.safeParse(body)
  if (!parsed.success || parsed.data.client_id !== url) return null
  const fields = parsed.data
  if (fields.grant_types && !fields.grant_types.includes('authorization_code')) return null
  if (fields.response_types && !fields.response_types.includes('code')) return null
  const keys = authOf(fields)
  // A redirect this server can't use is left out, as the client may list several.
  const rules = { native: true, appSchemes }
  const redirectURIs = fields.redirect_uris.filter((uri) => isAllowedRedirectURI(uri, rules))
  const scopes = scopesOf(fields, allowed)
  if (keys === undefined || redirectURIs.length === 0 || scopes.length === 0) return null
  return { name: fields.client_name, redirectURIs, scopes, keys }
}
