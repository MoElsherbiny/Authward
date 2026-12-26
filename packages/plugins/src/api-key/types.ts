import type { PublicUser, User } from '@authward/core'

/** What a key may do: actions by resource, such as `{ project: ['read'] }`. */
export type ApiKeyPermissions = Readonly<Record<string, readonly string[]>>

/** A per-key request limit. */
export interface ApiKeyRateLimit {
  /** Seconds in one window. */
  readonly window: number
  /** Most verified requests in one window. */
  readonly max: number
}

/** Who a new key is for, when `grantablePermissions` is a function. */
export interface ApiKeyOwner {
  readonly user: PublicUser
  /** The organization the key will belong to, or `null` for the user's own key. */
  readonly organizationId: string | null
  /** The user's roles in that organization, or `null`. */
  readonly role: string | null
}

/** What `authorize` gets: the key and the user it belongs to now. */
export interface ApiKeyAuthorization {
  readonly key: PublicApiKey
  /** The owner, or `null` for an organization's key. */
  readonly user: User | null
  /** The owner's roles in an organization right now, or `null` when they are not in it. */
  readonly roleIn: (organizationId: string) => Promise<string | null>
}

/** Options for {@link apiKey}. */
export interface ApiKeyOptions {
  /** Start of every key, so it can be told apart and found by secret scanners. Default `agk_`. */
  readonly prefix?: string
  /** Seconds a new key works when the request names none. Default 90 days. */
  readonly defaultExpiresIn?: number
  /** Longest life a key can ask for, in seconds. Default 365 days. */
  readonly maxExpiresIn?: number
  /** Let keys that never expire be made. Default `false`. */
  readonly allowNoExpiry?: boolean
  /** Most keys one user can hold. Default 50. */
  readonly maxKeysPerUser?: number
  /** Permissions every new key gets. Default none. */
  readonly defaultPermissions?: ApiKeyPermissions
  /** Most keys one organization can hold. Default 50. */
  readonly maxKeysPerOrganization?: number
  /**
   * Permissions users may ask for when they make a key themselves. Default none. A function
   * answers for each user, for example by their role in the organization.
   */
  readonly grantablePermissions?:
    | ApiKeyPermissions
    | ((owner: ApiKeyOwner) => ApiKeyPermissions | Promise<ApiKeyPermissions>)
  /**
   * Runs at every check and answers what the key's owner may do now, or `null` to refuse. The
   * key keeps only the permissions in the answer, so a key made by an admin gets weaker when
   * they are demoted. Without it a key keeps what it was given until someone changes it.
   */
  readonly authorize?: (
    input: ApiKeyAuthorization,
  ) => ApiKeyPermissions | null | Promise<ApiKeyPermissions | null>
  /** Default request limit for each key, or `false` for none. Default 100 a minute. */
  readonly rateLimit?: ApiKeyRateLimit | false
}

/** Options with defaults filled in. */
export interface ResolvedApiKey {
  readonly prefix: string
  readonly defaultExpiresIn: number
  readonly maxExpiresIn: number
  readonly allowNoExpiry: boolean
  readonly maxKeysPerUser: number
  readonly defaultPermissions: ApiKeyPermissions
  readonly maxKeysPerOrganization: number
  readonly grantablePermissions: (owner: ApiKeyOwner) => Promise<ApiKeyPermissions>
  readonly authorize: ApiKeyOptions['authorize']
  readonly rateLimit: ApiKeyRateLimit | false
}

/** A stored key. The key itself is never stored, only its SHA-256 hash. */
export interface ApiKeyRow {
  readonly [field: string]: unknown
  readonly id: string
  /** The user it belongs to, or `null` for an organization's key. */
  readonly userId: string | null
  /** The organization it belongs to, or `null` for a user's key. */
  readonly organizationId: string | null
  /** Who made an organization's key. The key stays when they leave. */
  readonly createdBy: string | null
  readonly name: string
  readonly start: string
  readonly keyHash: string
  readonly previousKeyHash: string | null
  readonly previousExpiresAt: Date | null
  readonly permissions: ApiKeyPermissions | null
  readonly enabled: boolean
  /** Who turned it off. Only an operator can turn it on again unless it was the `owner`. */
  readonly disabledBy: 'owner' | 'operator' | 'directory' | null
  readonly expiresAt: Date | null
  readonly lastUsedAt: Date | null
  readonly requestCount: number
  readonly rateLimitWindow: number | null
  readonly rateLimitMax: number | null
  readonly windowStart: Date | null
  readonly windowCount: number
  readonly createdAt: Date
  readonly updatedAt: Date
}

/** A key as it is shown: never the key or its hash. */
export interface PublicApiKey {
  readonly id: string
  /** The user it belongs to, or `null` for an organization's key. */
  readonly userId: string | null
  /** The organization it belongs to, or `null` for a user's key. */
  readonly organizationId: string | null
  /** Who made an organization's key. The key stays when they leave. */
  readonly createdBy: string | null
  readonly name: string
  /** The first characters of the key, to tell keys apart. */
  readonly start: string
  readonly permissions: ApiKeyPermissions
  readonly enabled: boolean
  /** Who turned it off. Only an operator can turn it on again unless it was the `owner`. */
  readonly disabledBy: 'owner' | 'operator' | 'directory' | null
  readonly expiresAt: Date | null
  readonly lastUsedAt: Date | null
  readonly requestCount: number
  readonly rateLimit: ApiKeyRateLimit | null
  readonly createdAt: Date
}

/** Why a key was refused. */
export type ApiKeyFailure =
  | 'INVALID_API_KEY'
  | 'API_KEY_DISABLED'
  | 'API_KEY_EXPIRED'
  | 'API_KEY_FORBIDDEN'
  | 'API_KEY_RATE_LIMITED'

/** What `verifyApiKey` returns. */
export type ApiKeyVerification =
  | { readonly valid: true; readonly key: PublicApiKey }
  | { readonly valid: false; readonly error: ApiKeyFailure; readonly retryAfter?: number }
