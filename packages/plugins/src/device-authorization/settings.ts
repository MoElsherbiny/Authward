import { AuthwardError } from '@authward/core'

/** A device app that may start the device flow, such as your CLI or TV app. */
export interface DeviceClient {
  /** The name shown to the user on the approval page, such as "Acme CLI". */
  readonly name: string
}

/** Options for {@link deviceAuthorization}. */
export interface DeviceAuthorizationOptions {
  /**
   * The apps that may ask for a code, by client id. Required: a client id that is not
   * here is refused, so no other app can start a sign-in in your name.
   */
  readonly clients: Readonly<Record<string, DeviceClient>>
  /**
   * The page of your app where the user types the code, such as `/device` or
   * `https://example.com/device`. It is returned to the device as `verification_uri`.
   */
  readonly verificationURI: string
  /** Seconds a code works. Default 600, from 60 to 1800. */
  readonly expiresIn?: number
  /** Seconds the device waits between polls. Default 5, from 1 to 60. */
  readonly interval?: number
  /**
   * Whether approving needs a recent proof of who the user is: a second factor in the last ten
   * minutes for users who have one, or a sign-in within `session.freshAge` for others. Default
   * true, because the device gets a new session that outlives the one that approved it.
   */
  readonly requireRecentSignIn?: boolean
}

/** The checked options. */
export interface DeviceAuthorizationSettings {
  readonly clients: ReadonlyMap<string, DeviceClient>
  readonly verificationURI: string
  readonly expiresIn: number
  readonly interval: number
  readonly requireRecentSignIn: boolean
}

const CLIENT_ID = /^[A-Za-z0-9._~-]{1,128}$/

function fail(message: string): never {
  throw new AuthwardError('INTERNAL_ERROR', { message: `deviceAuthorization: ${message}` })
}

function whole(
  value: number | undefined,
  fallback: number,
  min: number,
  max: number,
  name: string,
) {
  const result = value ?? fallback
  if (!Number.isInteger(result) || result < min || result > max)
    fail(`${name} must be a whole number from ${min} to ${max}`)
  return result
}

function checkURI(uri: string): string {
  if (uri.startsWith('/') && !uri.startsWith('//')) return uri
  try {
    const url = new URL(uri)
    const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1'
    if (url.protocol === 'https:' || (url.protocol === 'http:' && local)) return uri
  } catch {
    // Falls through to the error below.
  }
  return fail('verificationURI must be a path such as /device or an https URL')
}

function checkClients(clients: DeviceAuthorizationOptions['clients']): Map<string, DeviceClient> {
  const entries = Object.entries(clients ?? {})
  if (entries.length === 0) fail('list at least one client in clients')
  for (const [id, client] of entries) {
    if (!CLIENT_ID.test(id)) fail(`the client id "${id}" may use letters, digits and . _ ~ -`)
    if (typeof client?.name !== 'string' || client.name.trim() === '' || client.name.length > 100)
      fail(`the client "${id}" needs a name of 1 to 100 characters`)
  }
  return new Map(entries)
}

/** Checks the options. Throws `INTERNAL_ERROR` at startup when they are wrong. */
export function resolveDeviceAuthorization(
  options: DeviceAuthorizationOptions,
): DeviceAuthorizationSettings {
  return {
    clients: checkClients(options.clients),
    verificationURI: checkURI(options.verificationURI ?? ''),
    expiresIn: whole(options.expiresIn, 600, 60, 1800, 'expiresIn'),
    interval: whole(options.interval, 5, 1, 60, 'interval'),
    requireRecentSignIn: options.requireRecentSignIn !== false,
  }
}
