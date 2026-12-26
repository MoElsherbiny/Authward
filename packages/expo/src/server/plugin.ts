import { type AuthPlugin, AuthwardError } from '@authward/core'
import { type ExpoAuthorizeEndpoint, expoAuthorizeEndpoint } from './authorize-endpoint'
import { EXPO_ERROR_CODES } from './errors'
import {
  type ExpoExchangeEndpoint,
  type ExpoLinkEndpoint,
  expoExchangeEndpoint,
  expoLinkEndpoint,
} from './exchange-endpoint'
import { type ExpoFinishEndpoint, expoFinishEndpoint } from './finish-endpoint'
import { type ExpoFlowEndpoints, expoFlowEndpoints } from './flow-endpoints'
import { keepBrowserSessionHook } from './keep-session'
import { type ExpoOptions, resolveExpo } from './settings'

/** The Expo routes. */
export type ExpoEndpoints = ExpoFlowEndpoints & {
  readonly expoAuthorize: ExpoAuthorizeEndpoint
  readonly expoFinish: ExpoFinishEndpoint
  readonly expoExchange: ExpoExchangeEndpoint
  readonly expoLink: ExpoLinkEndpoint
}

/**
 * Server side of `@authward/expo`. Social and SSO sign-in, linking and emailed links run in
 * the system browser with PKCE, without touching who is signed in to that browser:
 * the browser gets a one-time code bound to the app's challenge, sends it back on the app
 * link, and only the app that holds the verifier can trade it for a session. Needs
 * `session: { bearer: true }`, so the app keeps its token in secure storage, not cookies.
 * @example
 * expo({ schemes: ['myapp'] })
 */
export function expo(options: ExpoOptions = {}): AuthPlugin<ExpoEndpoints> {
  const settings = resolveExpo(options)
  return {
    id: 'expo',
    endpoints: {
      ...expoFlowEndpoints(settings),
      expoAuthorize: expoAuthorizeEndpoint(settings),
      expoFinish: expoFinishEndpoint(settings),
      expoExchange: expoExchangeEndpoint(),
      expoLink: expoLinkEndpoint(),
    },
    hooks: { after: [keepBrowserSessionHook] },
    init: (context) => {
      if (!context.resolved.session.bearer)
        throw new AuthwardError('INVALID_OPTIONS', {
          message: 'expo: set session: { bearer: true }, so the app can hold its own token',
        })
    },
    rateLimit: [
      { path: '/expo/authorize', window: 60, max: 10 },
      { path: '/expo/finish', window: 60, max: 20 },
      { path: '/expo/exchange', window: 60, max: 10 },
      { path: '/expo/flow', window: 60, max: 10 },
      { path: '/expo/link-flow', window: 60, max: 10 },
      { path: '/expo/link', window: 60, max: 10 },
    ],
    $ERROR_CODES: EXPO_ERROR_CODES,
  }
}
