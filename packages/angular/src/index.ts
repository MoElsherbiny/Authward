/**
 * @authward/angular: a provider, a session signal, route guards and an HTTP interceptor.
 * @packageDocumentation
 */
export { type AuthRouteGuard, type GuardOptions, requireGuest, requireSession } from './guards'
export { authInterceptor } from './interceptor'
export {
  AUTH_CLIENT,
  AUTHWARD_CONFIG,
  type AuthwardConfig,
  type AuthwardOptions,
  type ClientSource,
  injectAuthClient,
  provideAuthward,
  type ResolvedAuthwardConfig,
  type ServerRequestInfo,
} from './provide'
export { injectSession, sessionReady } from './session'
