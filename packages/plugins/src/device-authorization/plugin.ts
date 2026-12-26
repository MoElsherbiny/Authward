import { type AuthPlugin, AuthwardError } from '@authward/core'
import { type DeviceCodeEndpoint, deviceCodeEndpoint } from './code-endpoint'
import { deviceSchema } from './schema'
import { type DeviceAuthorizationOptions, resolveDeviceAuthorization } from './settings'
import { type DeviceTokenEndpoint, deviceTokenEndpoint } from './token-endpoint'
import { type DeviceUserEndpoints, deviceUserEndpoints } from './user-endpoints'

/** The device flow routes. */
export type DeviceAuthorizationEndpoints = DeviceUserEndpoints & {
  readonly deviceCode: DeviceCodeEndpoint
  readonly deviceToken: DeviceTokenEndpoint
}

/**
 * The OAuth 2.0 device authorization grant (RFC 8628), for apps with no good keyboard:
 * CLIs, TVs and smart devices. The device gets a short user code, the user types it on
 * your approval page while signed in, and the device gets a session token it sends as
 * `Authorization: Bearer`. The token is a normal session, so list only your own apps
 * in `clients`. Needs `session.bearer` on.
 * @example
 * deviceAuthorization({ clients: { 'acme-cli': { name: 'Acme CLI' } }, verificationURI: '/device' })
 */
export function deviceAuthorization(
  options: DeviceAuthorizationOptions,
): AuthPlugin<DeviceAuthorizationEndpoints> {
  const settings = resolveDeviceAuthorization(options)
  return {
    id: 'device-authorization',
    schema: deviceSchema,
    endpoints: {
      deviceCode: deviceCodeEndpoint(settings),
      deviceToken: deviceTokenEndpoint(settings),
      ...deviceUserEndpoints(settings),
    },
    init: (context) => {
      if (!context.resolved.session.bearer)
        throw new AuthwardError('INTERNAL_ERROR', {
          message: 'deviceAuthorization: turn on session.bearer so devices can use their token',
        })
    },
    rateLimit: [
      { path: '/device/code', window: 60, max: 10 },
      // Polling every 5 seconds is 12 a minute; leave room for a few devices behind one IP.
      { path: '/device/token', window: 60, max: 60 },
      { path: '/device', window: 60, max: 10 },
      { path: '/device/approve', window: 60, max: 10 },
      { path: '/device/deny', window: 60, max: 10 },
    ],
  }
}
