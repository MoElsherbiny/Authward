/** The RFC 8628 and RFC 6749 errors the device routes can give. */
export type DeviceError =
  | 'invalid_request'
  | 'invalid_client'
  | 'invalid_grant'
  | 'unsupported_grant_type'
  | 'authorization_pending'
  | 'slow_down'
  | 'access_denied'
  | 'expired_token'

/** The grant type a device polls with. */
export const DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code'

const DESCRIPTIONS: Readonly<Record<DeviceError, string>> = {
  invalid_request: 'The request is missing a parameter or repeats one.',
  invalid_client: 'This client may not use the device flow.',
  invalid_grant: 'The device code is not valid.',
  unsupported_grant_type: 'Only the device_code grant is supported here.',
  authorization_pending: 'The user has not approved this device yet.',
  slow_down: 'Polling too fast. Wait longer between requests.',
  access_denied: 'The user turned this device down.',
  expired_token: 'The device code expired. Start again.',
}

/** Headers every answer carries, so nothing caches a code or a token. */
export const NO_STORE: Readonly<Record<string, string>> = {
  'content-type': 'application/json',
  'cache-control': 'no-store',
  pragma: 'no-cache',
}

/** An RFC 6749 section 5.2 error answer. */
export function deviceError(error: DeviceError, extra: Record<string, unknown> = {}): Response {
  const status = error === 'invalid_client' ? 401 : 400
  const body = { error, error_description: DESCRIPTIONS[error], ...extra }
  return new Response(JSON.stringify(body), { status, headers: NO_STORE })
}

/** A JSON answer with the no-store headers. */
export function deviceJson(body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: NO_STORE })
}

/** True when the request body is a form, as RFC 8628 requires. */
export function isForm(headers: Headers): boolean {
  const type = headers.get('content-type') ?? ''
  return type.toLowerCase().startsWith('application/x-www-form-urlencoded')
}

/**
 * Reads the named fields of a body. Each must be a single string of 1 to `max`
 * characters; a repeated field arrives as an array and makes the whole request invalid.
 * @returns the fields, with missing ones left out, or null when the body is malformed
 */
export function readFields(
  body: unknown,
  names: readonly string[],
  max = 512,
): Partial<Record<string, string>> | null {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return null
  const record = body as Record<string, unknown>
  const out: Partial<Record<string, string>> = {}
  for (const name of names) {
    const value = record[name]
    if (value === undefined) continue
    if (typeof value !== 'string' || value.length === 0 || value.length > max) return null
    out[name] = value
  }
  return out
}
