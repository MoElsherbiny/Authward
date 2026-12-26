/** The OAuth 2.0 errors the provider answers with. */
export type OidcErrorCode =
  | 'invalid_request'
  | 'invalid_client'
  | 'invalid_grant'
  | 'invalid_scope'
  | 'unsupported_grant_type'
  | 'unsupported_response_type'
  | 'access_denied'
  | 'login_required'
  | 'consent_required'
  | 'request_not_supported'
  | 'request_uri_not_supported'
  | 'invalid_request_uri'
  | 'invalid_redirect_uri'
  | 'invalid_client_metadata'
  | 'invalid_token'
  | 'invalid_target'
  | 'invalid_dpop_proof'
  | 'temporarily_unavailable'

/** An error to answer with, and the reason for the client's developer. */
export interface OidcFailure {
  readonly error: OidcErrorCode
  readonly description: string
}

/** Tokens and errors from these routes must never be cached. */
export const NO_STORE: Readonly<Record<string, string>> = {
  'cache-control': 'no-store',
  pragma: 'no-cache',
}

/** A JSON response that no cache may keep. */
export function oidcJson(
  body: unknown,
  status = 200,
  extra: Record<string, string> = {},
): Response {
  const headers = { 'content-type': 'application/json', ...NO_STORE, ...extra }
  return new Response(JSON.stringify(body), { status, headers })
}

/** An OAuth error response. `invalid_client` gets 401 and a Basic challenge. */
export function oidcError(error: OidcErrorCode, description: string): Response {
  const body = { error, error_description: description }
  if (error === 'invalid_client')
    return oidcJson(body, 401, {
      'www-authenticate': 'Basic realm="authward", charset="UTF-8"',
    })
  if (error === 'invalid_token')
    return oidcJson(body, 401, {
      'www-authenticate': `Bearer error="invalid_token", error_description="${description}"`,
    })
  if (error === 'access_denied') return oidcJson(body, 403)
  if (error === 'temporarily_unavailable') return oidcJson(body, 503, { 'retry-after': '60' })
  return oidcJson(body, 400)
}

/** True when the body was sent as a form, as RFC 6749 asks. */
export function isForm(headers: Headers): boolean {
  const type = headers.get('content-type') ?? ''
  return type.toLowerCase().startsWith('application/x-www-form-urlencoded')
}

/** Fields read from a form or query, or the name of the first one that is not usable. */
export type ReadFields<K extends string> =
  | { readonly ok: true; readonly fields: Partial<Record<K, string>> }
  | { readonly ok: false; readonly bad: K | null }

/**
 * Reads single string fields from a parsed form or query. A repeated, non-string or too long
 * field makes the whole request bad, since RFC 6749 says a parameter must not appear twice.
 */
export function readFields<K extends string>(
  input: unknown,
  names: readonly K[],
  max = 2048,
): ReadFields<K> {
  if (typeof input !== 'object' || input === null) return { ok: false, bad: null }
  const record = input as Record<string, unknown>
  const fields: Partial<Record<K, string>> = {}
  for (const name of names) {
    const value = record[name]
    if (value === undefined || value === '') continue
    if (typeof value !== 'string' || value.length > max) return { ok: false, bad: name }
    fields[name] = value
  }
  return { ok: true, fields }
}

/** The text of the error for a field {@link readFields} refused. */
export function badField(name: string | null): string {
  return name ? `${name} is repeated or too long.` : 'Send the parameters as a form.'
}
