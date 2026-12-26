import type { ResolvedClientCredentials } from '../clients/types'
import type { ResolvedJwt } from '../types'
import type { ResolvedOidc } from './types'

/** Everything the provider routes work from. */
export interface Provider {
  readonly jwt: ResolvedJwt
  readonly settings: ResolvedOidc
  /** The client credentials settings, when machine clients may use the token route too. */
  readonly machines: ResolvedClientCredentials | null
}
