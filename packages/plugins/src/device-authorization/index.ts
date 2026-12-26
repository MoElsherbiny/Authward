/**
 * Sign-in for devices without a keyboard.
 * @packageDocumentation
 */

export type { DeviceCodeEndpoint } from './code-endpoint'
export {
  type DeviceAuthorizationEndpoints,
  deviceAuthorization,
} from './plugin'
export type {
  DeviceAuthorizationOptions,
  DeviceClient,
} from './settings'
export type { DeviceTokenEndpoint } from './token-endpoint'
export type {
  DeviceRequest,
  DeviceUserEndpoints,
  UserCodeBody,
  UserCodeQuery,
} from './user-endpoints'
