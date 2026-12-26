import type { OAuthProvider } from '../../src/oauth/types'
import type { MockRoutes } from './mock-provider'

/** One built-in provider, with the routes its mock answers on. */
export interface ProviderCase {
  readonly id: string
  readonly make: (clientId: string, clientSecret: string) => OAuthProvider
  readonly routes: MockRoutes
  /** Whether the provider can say an email is verified. */
  readonly verifiesEmail: boolean
  /** `false` when the provider never shares an email, so it can't create a user. */
  readonly sharesEmail?: boolean
}

export const secrets = (clientId: string, clientSecret: string) => ({ clientId, clientSecret })
