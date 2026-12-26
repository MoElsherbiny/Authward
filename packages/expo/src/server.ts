/**
 * The server plugin: `plugins: [expo({ schemes: ['myapp'] })]`.
 * @module
 */
export { EXPO_ERROR_CODES, type ExpoErrorCode } from './server/errors'
export { challengeOf } from './server/exchange-endpoint'
export type { StartedFlow } from './server/flow-endpoints'
export { type ExpoEndpoints, expo } from './server/plugin'
export type {
  AuthorizeQuery,
  ExchangeBody,
  FinishQuery,
  FlowBody,
  LinkBody,
  LinkFlowBody,
} from './server/schemas'
export type { ExpoOptions } from './server/settings'
