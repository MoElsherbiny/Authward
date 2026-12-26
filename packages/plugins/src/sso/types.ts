import type { ResolveHost } from '../shared/public-address'
import type { RoleRule } from './role-rules'

/** Options for {@link sso}. */
export interface SsoOptions {
  /** Role for members who join through SSO with no matching group. Default `member`. */
  readonly defaultRole?: string
  /**
   * Roles a connection's role mapping may give. Default `['member', 'admin']`. `owner` is
   * refused unless you list it, so an identity provider can't make someone an owner.
   */
  readonly assignableRoles?: readonly string[]
  /** Turns off creating users at first sign-in. Existing users still sign in. Default off. */
  readonly disableSignUp?: boolean
  /** Most connections per organization, 1 to 50. Default 5. */
  readonly maximumConnections?: number
  /** Most domains per organization, 1 to 200. Default 20. */
  readonly maximumDomains?: number
  /**
   * Members an organization may have before SSO stops adding new ones, 1 to 100000. People
   * over the limit still sign in but join nothing, and `organization.join-skipped` is sent.
   * Default: `membershipLimit` of the organization plugin.
   */
  readonly membershipLimit?: number
  /**
   * Days a verified domain keeps working after its TXT record is gone, 1 to 90. Default 7.
   * `recheckSsoDomains` looks; run it on a schedule.
   */
  readonly domainGracePeriod?: number
  /**
   * Looks up the TXT records of a name. Default: DNS over HTTPS at `cloudflare-dns.com`,
   * through `advanced.fetch`.
   */
  readonly resolveTxt?: (name: string) => Promise<readonly string[]>
  /**
   * Looks up the issuer's host, and the hosts of the token, keys and userinfo URLs, before
   * the server fetches them; a private address refuses the issuer. Default: DNS over HTTPS at
   * `cloudflare-dns.com` through `advanced.fetch`. `null` turns it off, for a `fetch` that
   * goes through an egress proxy that blocks private networks.
   */
  readonly resolveHost?: ResolveHost | null
}

/** A domain an organization claims for SSO. */
export interface SsoDomain {
  readonly id: string
  readonly organizationId: string
  readonly domain: string
  /** The value to publish in the TXT record. Not a secret: anyone can read DNS. */
  readonly verificationToken: string
  readonly verifiedAt: Date | null
  /** When the TXT record was last looked up. */
  readonly lastCheckedAt: Date | null
  /** Since when the TXT record of a verified domain is gone, or `null` while it is there. */
  readonly failingSince: Date | null
  readonly createdAt: Date
  readonly updatedAt: Date
}

/** The DNS record that proves an organization owns a domain. */
export interface SsoDnsRecord {
  readonly type: 'TXT'
  readonly name: string
  readonly value: string
}

/** An OpenID Connect connection to an organization's identity provider. */
export interface SsoConnection {
  readonly id: string
  readonly organizationId: string
  /** The id in URLs, such as `acme`. Accounts use the row id, so it is never reused. */
  readonly providerId: string
  readonly name: string
  readonly issuer: string
  readonly clientId: string
  readonly scopes: readonly string[]
  /**
   * How the client secret is sent to the token endpoint, or `null` to follow the issuer's
   * OpenID configuration.
   */
  readonly tokenAuth: 'basic' | 'post' | null
  /**
   * Accept users whose `email_verified` claim is false, for a provider that always sends false.
   * Leave it off when people can register at the provider themselves.
   */
  readonly trustUnverifiedEmail: boolean
  /** The ID token or userinfo claim that lists the user's groups, such as `groups`. */
  readonly groupsClaim: string | null
  /** Group to role, checked in order. The first group the user is in wins. */
  readonly roleMapping: readonly RoleRule[]
  readonly defaultRole: string | null
  readonly enabled: boolean
  readonly createdAt: Date
  readonly updatedAt: Date
}

/** The stored row: the public fields and the sealed client secret. */
export type SsoConnectionRow = SsoConnection & { readonly clientSecret: string | null }
