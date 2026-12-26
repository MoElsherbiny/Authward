/** Options for {@link ssoSetup}. */
export interface SsoSetupOptions {
  /** Organization roles that may make, list and stop setup links. Never empty. */
  readonly adminRoles?: readonly string[]
  /**
   * Organization roles that may approve a connection. A new connection can sign in as anyone
   * on the organization's domains, owners included, so the default is `['owner']`.
   */
  readonly approverRoles?: readonly string[]
  /** How long a link works, in seconds: 1 hour to 14 days. Defaults to 3 days. */
  readonly linkLifetime?: number
  /**
   * Your setup page, such as `https://your-app.com/sso-setup`. When set, a new link comes with
   * a ready URL that carries the token after `#`, so it never reaches server logs.
   */
  readonly portalURL?: string
  /**
   * Issuer hosts the portal accepts, such as `['okta.com', 'microsoftonline.com']`. A host
   * matches itself and its subdomains. Leave it out to accept any public host.
   */
  readonly issuerHosts?: readonly string[]
}

/** A SCIM token a link made, waiting for approval, and the expiry it gets back then. */
export interface PendingScimToken {
  readonly id: string
  readonly expiresAt: Date
}

/** A setup link as it is stored. The token itself is never stored. */
export interface SsoSetupLinkRow {
  readonly id: string
  readonly organizationId: string
  readonly tokenHash: string
  readonly createdBy: string
  readonly expiresAt: Date
  readonly lastUsedAt: Date | null
  readonly finishedAt: Date | null
  readonly snapshot: string | null
  readonly connectionIds: readonly string[]
  readonly scimTokens: readonly PendingScimToken[]
  readonly pendingDomains: readonly string[]
  readonly createdAt: Date
  readonly updatedAt: Date
}

/** A setup link without its hash, as the admin routes return it. */
export interface SsoSetupLink {
  readonly id: string
  readonly organizationId: string
  readonly createdBy: string
  readonly expiresAt: Date
  readonly lastUsedAt: Date | null
  /** Connections the IT team made with this link. They stay off until an admin approves. */
  readonly connectionIds: readonly string[]
  /** SCIM tokens the IT team made with this link. They don't work until an admin approves. */
  readonly scimTokenIds: readonly string[]
  /** Domains verified through this link, staged until an admin approves. */
  readonly pendingDomains: readonly string[]
  /** Digest of the pending artifacts, which may be passed back to `approveSsoSetupLink`. */
  readonly reviewHash: string
  readonly createdAt: Date
}
