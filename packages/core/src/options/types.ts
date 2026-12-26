import type { IdStrategy } from '../crypto/random'
import type { ModelCustomisation } from '../domain/customise-schema'
import type { EventListener } from '../events/types'
import type { LoggerOptions } from '../logger/logger'
import type { FetchFn } from '../oauth/http'
import type { AuthPlugin } from '../plugins/types'
import type { RateLimitOptions, ResolvedRateLimit } from '../rate-limit/types'
import type { DatabaseHooks, EndpointHooks } from '../services/hooks'
import type { Adapter } from '../storage/adapter'
import type { SecondaryStorage } from '../storage/secondary-storage'
import type { TelemetryOptions } from '../telemetry/types'
import type {
  EmailAndPasswordOptions,
  EmailLinkOptions,
  EmailVerificationOptions,
  ResolvedAccountSettings,
  UserOptions,
} from './email-password-types'
import type {
  CookieOptions,
  RequestOptions,
  ResolvedSessionSettings,
  SessionOptions,
} from './session-types'
import type { ResolvedSocialSettings, SocialOptions } from './social-types'
import type {
  AllowedBaseURLs,
  BaseURLResolver,
  ResolvedUrls,
  TrustedOriginsResolver,
} from './url-types'

/** Settings most apps never change. */
export interface AdvancedOptions extends CookieOptions, RequestOptions {
  /** How record ids are made. Default `random` (32 characters). */
  readonly generateId?: IdStrategy
  /** The largest request body accepted, in bytes. Default 1 MB, at most 10 MB. */
  readonly maxBodySize?: number
  /** The fetch used to reach OAuth providers, for example behind a proxy. Default the global `fetch`. */
  readonly fetch?: FetchFn
  /**
   * Keeps work running after the response, so emails and webhooks don't slow a request down or
   * reveal by timing whether an account exists. Use `waitUntil` from `cloudflare:workers`,
   * `after` from `next/server`, or `(promise) => void promise` on a long-running server.
   */
  readonly waitUntil?: (promise: Promise<unknown>) => void
}

/** Everything `createAuth` accepts. */
export interface AuthOptions extends SocialOptions {
  /** Your app's name, used in emails and authenticator apps. */
  readonly appName?: string
  /**
   * The secret that signs cookies and derives every other key. At least 32 random
   * characters. Falls back to the `AUTH_SECRET` environment variable.
   */
  readonly secret?: string | undefined
  /**
   * Retired secrets, newest first. Cookies, sealed values and backup codes made with them
   * still work, while everything new uses `secret`. Falls back to the comma-separated
   * `AUTH_PREVIOUS_SECRETS` environment variable. Before you drop one, run `npx @authward/cli reseal`
   * so nothing stored still needs it. Never list a secret that leaked.
   */
  readonly previousSecrets?: readonly string[]
  /**
   * Your app's public URL, used for links in emails. Set it in production. When missing,
   * a request's own origin is used only if it is in `trustedOrigins` or is a local address,
   * so a forged `Host` header can't point emailed links at another site. For an app on
   * several hosts, pass `{ allowed, fallback }`, or a function that looks the host up.
   */
  readonly baseURL?: string | AllowedBaseURLs | BaseURLResolver | undefined
  /** Where the auth routes live. Default `/api/auth`. */
  readonly basePath?: string
  /**
   * Other origins allowed to call the auth routes, such as an admin app. An entry may hold
   * one star in its first label, such as `https://*.example.com`, under a domain you own. Pass
   * a function to work the list out per request, for example from customer domains.
   */
  readonly trustedOrigins?: readonly string[] | TrustedOriginsResolver
  /** The database adapter, or a function that builds one. */
  readonly database: Adapter | (() => Adapter)
  /**
   * Custom table and column names, for example
   * `{ user: { modelName: 'users', fields: { emailVerified: 'email_verified' } } }`.
   */
  readonly models?: Readonly<Record<string, ModelCustomisation>>
  /** How long sessions last, how they refresh and the optional cookie cache. */
  readonly session?: SessionOptions
  /** Sign-up and sign-in with email and password. Off by default. */
  readonly emailAndPassword?: EmailAndPasswordOptions
  /** Email verification links. */
  readonly emailVerification?: EmailVerificationOptions
  /** Whether links from emails ask before they verify, change or delete an account. */
  readonly emailLinks?: EmailLinkOptions
  /** Changing the email address and deleting the account. */
  readonly user?: UserOptions
  /** A key-value store for sessions and counters, such as Redis or Cloudflare KV. */
  readonly secondaryStorage?: SecondaryStorage
  /** Plugins that add endpoints, tables, hooks and errors. */
  readonly plugins?: readonly AuthPlugin[]
  /** Request limits per client IP. On by default, with strict limits on sign-in paths. */
  readonly rateLimit?: RateLimitOptions
  /** Receives every security event, such as sign-ins, failures and password changes. */
  readonly onEvent?: EventListener
  /** Code that runs before or after matching endpoints. */
  readonly hooks?: EndpointHooks
  /** Code that runs before or after rows are created, updated or deleted. */
  readonly databaseHooks?: DatabaseHooks
  /** Where logs go and how much is logged. */
  readonly logger?: LoggerOptions
  /** OpenTelemetry traces and metrics for every request and database call. */
  readonly telemetry?: TelemetryOptions
  /** Cookie names and attributes, IP headers, id generation and other low-level settings. */
  readonly advanced?: AdvancedOptions
}

/** Options after validation, with every default filled in. */
export interface ResolvedOptions
  extends ResolvedSessionSettings,
    ResolvedAccountSettings,
    ResolvedUrls,
    ResolvedSocialSettings {
  readonly appName: string
  readonly secret: string
  readonly previousSecrets: readonly string[]
  readonly basePath: string
  readonly adapter: Adapter
  readonly plugins: readonly AuthPlugin[]
  readonly generateId: IdStrategy
  readonly maxBodySize: number
  readonly rateLimit: ResolvedRateLimit
}
