import type { Session, User } from '../domain/models'
import type { ModelDefinition } from '../domain/schema'
import type { EventListener } from '../events/types'
import type { EndpointRecord } from '../http/endpoint'
import type { OAuthProvider } from '../oauth/types'
import type { ResolvedOptions } from '../options/types'
import type { RateLimitRule } from '../rate-limit/types'
import type { AuthContext } from '../services/context'
import type { AfterHook, BeforeHook, HookContext } from '../services/hooks'
import type { SignInGate } from '../sign-in/types'
import type { DataStore } from '../storage/data-store'
import type { KeyedColumn, SealedColumn } from '../storage/sealed-column'

/** A hook that runs only for requests its matcher accepts. */
export interface PluginHook<H> {
  readonly matcher: (ctx: HookContext) => boolean
  readonly handler: H
  /**
   * Runs before every hook without it, whatever the plugin order, for an after hook that
   * changes headers the others read.
   */
  readonly first?: boolean
}

/** A before hook for paths under a pattern, such as `/admin/*`. */
export interface PluginMiddleware {
  /** An exact path, or a prefix ending in `/*`. */
  readonly path: string
  readonly middleware: BeforeHook
}

/** A rate-limit rule a plugin adds for its own paths. Users' custom rules win. */
export interface PluginRateLimit extends RateLimitRule {
  /** An exact path, or a prefix ending in `/*`. */
  readonly path: string
}

/** What a plugin stores that lets someone into an account, such as a passkey or an API key. */
export interface PluginCredentials {
  /** Models with a `userId` field whose rows are ways in, or count as a second factor. */
  readonly models?: readonly string[]
  /** User fields to set back when those rows go, such as `{ twoFactorEnabled: false }`. */
  readonly userFields?: Readonly<Record<string, unknown>>
}

/** A plugin's part in deleting a user. */
export interface PluginUserDeletion {
  /** Runs before anything is deleted. Throw to refuse, for example for an only owner. */
  readonly check?: (
    user: User & Record<string, unknown>,
    context: AuthContext,
  ) => void | Promise<void>
  /**
   * Runs inside the deletion, with the store of its transaction. Remove rows that no foreign
   * key covers here, and throw to undo everything. Unlike an event listener, it can't be missed.
   */
  readonly run?: (
    user: User & Record<string, unknown>,
    ctx: { readonly store: DataStore; readonly context: AuthContext },
  ) => void | Promise<void>
}

/** The types of the fields a plugin adds, so `auth.api` and the client know them. */
export interface PluginFields {
  /** Fields added to the user the API returns, such as `{ role: string | null }`. */
  readonly user?: object
  /** Fields added to the session the API returns. */
  readonly session?: object
  /** Fields sign-up and `updateUser` also accept, for schema fields with `input: true`. */
  readonly input?: object
}

/**
 * A server plugin. Authward's own features are built with this same shape. The second type
 * argument names the user and session fields the plugin adds.
 */
export interface AuthPlugin<
  E extends EndpointRecord = EndpointRecord,
  F extends PluginFields = PluginFields,
> {
  /** A unique id such as `twoFactor`. */
  readonly id: string
  /** Endpoints added to `auth.handler` and `auth.api`. */
  readonly endpoints?: E
  /** New models, or new fields on existing models. */
  readonly schema?: Readonly<Record<string, Partial<ModelDefinition>>>
  /** Hooks around endpoints. */
  readonly hooks?: {
    readonly before?: readonly PluginHook<BeforeHook>[]
    readonly after?: readonly PluginHook<AfterHook>[]
  }
  /** Before hooks for some paths only. */
  readonly middlewares?: readonly PluginMiddleware[]
  /** Rate limits for this plugin's paths. */
  readonly rateLimit?: readonly PluginRateLimit[]
  /** Takes part in sign-in: assess the attempt, offer challenges, react to the result. */
  readonly signIn?: SignInGate
  /**
   * Ways into an account this plugin stores. They are removed when a user proves an email
   * that someone else may have registered first.
   */
  readonly credentials?: PluginCredentials
  /** Takes part in deleting a user: refuse it, or clean up with it. */
  readonly userDeletion?: PluginUserDeletion
  /** Columns this plugin fills with sealed values, so `resealSecrets` can move them. */
  readonly sealed?: readonly SealedColumn[]
  /** Columns of keyed hashes that depend on the secret they were made with. */
  readonly keyed?: readonly KeyedColumn[]
  /** OAuth providers this plugin adds, such as the ones `genericOAuth` builds. */
  readonly socialProviders?: readonly OAuthProvider[]
  /** Receives every security event. */
  readonly onEvent?: EventListener
  /**
   * Runs when a session in use is extended, at most once per `session.updateAge`. Nobody signs in
   * again while a session is extended, so this is the sign that its user is still active.
   */
  readonly onSessionExtended?: (session: Session, context: AuthContext) => void | Promise<void>
  /**
   * Ids of plugins that must come before this one in the `plugins` array. Hooks, sign-in checks
   * and event listeners run in that order. Ids of plugins that aren't used are ignored.
   */
  readonly runsAfter?: readonly string[]
  /** Ids of plugins that must come after this one. The other half of `runsAfter`. */
  readonly runsBefore?: readonly string[]
  /**
   * Checks options synchronously during `createAuth`. Throw `INVALID_OPTIONS` when incompatible.
   * `paths` holds the path of every endpoint, from core and from all plugins.
   */
  readonly validate?: (resolved: ResolvedOptions, paths: readonly string[]) => void
  /** Runs once when the auth context is ready. */
  readonly init?: (context: AuthContext) => void | Promise<void>
  /**
   * What sign-in and account pages may know, from `GET /ui-config`. Everyone can read it, so
   * keep secrets and anything about users out.
   */
  readonly publicInfo?: Readonly<Record<string, string | number | boolean>>
  /** Error codes this plugin raises, with their HTTP status. */
  readonly $ERROR_CODES?: Readonly<Record<string, number>>
  /** Types only: carries `F` for inference. Never set it. */
  readonly $Fields?: F
}
