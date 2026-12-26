/** Options for {@link scim}. */
export interface ScimOptions {
  /** Role for users the directory adds to the organization. Default `member`. Never an owner role. */
  readonly defaultRole?: string
  /**
   * Members an organization may have before SCIM stops adding new ones, 1 to 100000.
   * Default: `membershipLimit` of the organization plugin.
   */
  readonly membershipLimit?: number
  /** Most tokens per organization, 1 to 20. Default 3, so an old token can be rotated out. */
  readonly maximumTokens?: number
  /** Seconds a new token works, 1 day to 2 years. Default 1 year. */
  readonly tokenLifetime?: number
  /**
   * Lets the directory change a user's email address. Default off: the new name is kept on
   * the link and the email stays as it is. When on, every session of the user ends.
   */
  readonly allowEmailChange?: boolean
  /**
   * Deletes a user's password, passkeys, linked accounts and API keys when the directory removes
   * them, so nothing old works if they or someone with their address returns. Default off: then
   * it happens only when they come back without the same `externalId`.
   */
  readonly revokeCredentialsOnRemove?: boolean
  /**
   * Organization roles for directory groups, by group name, such as
   * `{ 'Engineering Leads': 'admin' }`. A user in several groups gets the role listed first,
   * so put the strongest role first. Users in no mapped group get `defaultRole`. Never an
   * owner role, and owners are never changed.
   */
  readonly groupRoles?: Readonly<Record<string, string>>
}

/** A token the identity provider uses to call the SCIM routes, without its secret. */
export interface ScimToken {
  readonly id: string
  readonly organizationId: string
  readonly name: string
  /** The first characters, to tell tokens apart. */
  readonly start: string
  readonly expiresAt: Date
  readonly lastUsedAt: Date | null
  readonly createdAt: Date
}

/** The stored token: the public fields and the hash of the secret. */
export type ScimTokenRow = ScimToken & { readonly tokenHash: string }

/** A user the directory manages for one organization. */
export interface ScimUserRow {
  readonly id: string
  readonly organizationId: string
  readonly userId: string
  readonly userName: string
  readonly externalId: string | null
  readonly displayName: string | null
  readonly active: boolean
  /** True after the directory deleted the user. Sign-in stays blocked. */
  readonly removed: boolean
  readonly createdAt: Date
  readonly updatedAt: Date
}

/** A group the directory manages for one organization. */
export interface ScimGroupRow {
  readonly id: string
  readonly organizationId: string
  readonly displayName: string
  readonly externalId: string | null
  readonly createdAt: Date
  readonly updatedAt: Date
}

/** One user in one group. */
export interface ScimGroupMemberRow {
  readonly id: string
  readonly organizationId: string
  readonly groupId: string
  readonly userId: string
}
