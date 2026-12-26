import type { FetchFn } from '../oauth/http'
import type { OAuthProvider } from '../oauth/types'

/** How provider accounts join existing users. */
export interface AccountLinkingOptions {
  /** Lets signed-in users link providers. Default true. */
  readonly enabled?: boolean
  /**
   * Providers allowed to join an existing user with the same email on sign-in. The
   * provider must say the email is verified. When the existing user never verified it, their
   * old password and other sign-in methods are removed first. Default none.
   */
  readonly trustedProviders?: readonly string[]
  /**
   * Lets users link a provider account with another email, or one the provider does not say it
   * checked, as with Facebook and Microsoft by default. Default false.
   */
  readonly allowDifferentEmails?: boolean
}

/** Lets preview deployments use the one callback URL registered for production. */
export interface OAuthProxyOptions {
  /** The origin whose callback URLs are registered at the providers. */
  readonly productionURL: string
  /**
   * A secret that production and the previews share, at least 32 random characters. Use a
   * separate one, not `secret`, so a preview never holds production's keys.
   */
  readonly secret: string
  /**
   * The previews production may send a sign-in back to: exact origins, or patterns with one
   * star such as `https://*-my-team.vercel.app`.
   */
  readonly previewOrigins: readonly string[]
}

/** Proxy settings after validation. */
export interface ResolvedOAuthProxy {
  readonly productionOrigin: string
  readonly secret: string
  readonly previewOrigins: readonly string[]
}

/** Social sign-in settings in `createAuth` options. */
export interface SocialOptions {
  /**
   * The providers users can sign in with, such as
   * `[github({ clientId, clientSecret })]` from `@authward/core/social-providers`.
   */
  readonly socialProviders?: readonly OAuthProvider[]
  /** When a sign-in with a provider may join an existing account with the same email. */
  readonly accountLinking?: AccountLinkingOptions
  /**
   * Social sign-in on preview deployments, whose changing addresses can't be registered at a
   * provider. Set the same value on production and on the previews.
   */
  readonly oauthProxy?: OAuthProxyOptions
}

/** Social sign-in settings after validation. */
export interface ResolvedSocialSettings {
  readonly socialProviders: ReadonlyMap<string, OAuthProvider>
  readonly accountLinking: Required<AccountLinkingOptions>
  readonly oauthProxy: ResolvedOAuthProxy | undefined
  /** The fetch used to reach providers. */
  readonly fetch: FetchFn
}
