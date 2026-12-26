import { findResource } from '../resources'
import type { OidcFailure } from './oauth'
import type { OidcClientRow } from './rows'
import type { ResolvedOidc } from './types'

/** Every parameter of an authorization request the provider reads. */
export const AUTHORIZE_FIELDS = [
  'response_type',
  'response_mode',
  'client_id',
  'redirect_uri',
  'scope',
  'state',
  'nonce',
  'code_challenge',
  'code_challenge_method',
  'prompt',
  'max_age',
  'login_hint',
  'id_token_hint',
  'request',
  'request_uri',
  'resource',
  'dpop_jkt',
] as const

/** The parameters of an authorization request, once each. */
export type AuthorizeFields = Partial<Record<(typeof AUTHORIZE_FIELDS)[number], string>>

const CHALLENGE = /^[A-Za-z0-9._~-]{43,128}$/
const THUMBPRINT = /^[A-Za-z0-9_-]{43}$/
const PROMPTS = new Set(['none', 'consent', 'login', 'select_account'])

/** A checked authorization request. */
export interface AuthorizeRequest {
  readonly client: OidcClientRow
  readonly redirectURI: string
  readonly scopes: readonly string[]
  readonly state: string | null
  readonly nonce: string | null
  readonly codeChallenge: string
  readonly resource: string | null
  readonly prompts: ReadonlySet<string>
  /** The oldest sign-in the client accepts, in seconds, or `null` for any. */
  readonly maxAge: number | null
  readonly loginHint: string | null
  readonly idTokenHint: string | null
  readonly dpopKey: string | null
}

/** Scopes in the request, when every one is known to the provider and allowed for the client. */
export function requestedScopes(
  scope: string | undefined,
  allowed: ReadonlySet<string>,
  client: readonly string[],
): string[] | null {
  if (!scope) return null
  const list = [...new Set(scope.split(' ').filter(Boolean))]
  if (list.length === 0 || list.length > 30) return null
  return list.every((name) => allowed.has(name) && client.includes(name)) ? list : null
}

function flowProblem(fields: AuthorizeFields): OidcFailure | null {
  const bad = (description: string): OidcFailure => ({ error: 'invalid_request', description })
  if (fields.request)
    return { error: 'request_not_supported', description: 'Request objects are not supported.' }
  if (fields.response_type !== 'code')
    return { error: 'unsupported_response_type', description: 'Only response_type=code works.' }
  if (fields.response_mode && fields.response_mode !== 'query')
    return bad('Only response_mode=query works.')
  if (!fields.code_challenge || !CHALLENGE.test(fields.code_challenge))
    return bad('A PKCE code_challenge is required.')
  if (fields.code_challenge_method !== 'S256') return bad('code_challenge_method must be S256.')
  if (fields.max_age && !/^\d{1,9}$/.test(fields.max_age))
    return bad('max_age must be a whole number of seconds.')
  if (fields.dpop_jkt && !THUMBPRINT.test(fields.dpop_jkt))
    return bad('dpop_jkt must be a SHA-256 key thumbprint.')
  return null
}

function promptsOf(value: string | undefined): Set<string> | null {
  const list = new Set((value ?? '').split(' ').filter(Boolean))
  if ([...list].some((prompt) => !PROMPTS.has(prompt))) return null
  return list.has('none') && list.size > 1 ? null : list
}

/** Checks everything but the client and its redirect URI, which the caller has checked. */
export function checkAuthorizeFields(
  fields: AuthorizeFields,
  client: OidcClientRow,
  redirectURI: string,
  settings: ResolvedOidc,
): AuthorizeRequest | OidcFailure {
  const problem = flowProblem(fields)
  if (problem) return problem
  const prompts = promptsOf(fields.prompt)
  if (!prompts)
    return {
      error: 'invalid_request',
      description: 'prompt may hold login, consent and select_account, or none on its own.',
    }
  const scopes = requestedScopes(fields.scope, settings.scopes, client.scopes)
  if (!scopes) return { error: 'invalid_scope', description: 'A scope is missing or not allowed.' }
  const resource = fields.resource ? findResource(settings.resources, fields.resource) : null
  const missingTarget = !resource && settings.resources.size > 0 && !scopes.includes('openid')
  if ((fields.resource && resource === null) || missingTarget)
    return {
      error: 'invalid_target',
      description: 'The resource is missing or not one this server issues for.',
    }
  return {
    client,
    redirectURI,
    scopes,
    state: fields.state ?? null,
    nonce: fields.nonce ?? null,
    codeChallenge: fields.code_challenge ?? '',
    resource,
    prompts,
    maxAge: fields.max_age ? Number(fields.max_age) : null,
    loginHint: fields.login_hint ?? null,
    idTokenHint: fields.id_token_hint ?? null,
    dpopKey: fields.dpop_jkt ?? null,
  }
}
