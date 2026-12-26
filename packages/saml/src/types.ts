import type { RoleRule } from '@authward/plugins'

/** An RSA key this app signs its SAML messages with, and its certificate. Both are PEM. */
export interface SamlSigningKey {
  /** The private key, PKCS #8 or PKCS #1, without a passphrase. Keep it secret. */
  readonly privateKey: string
  /** The certificate identity providers check signatures with. A self-signed one is fine. */
  readonly certificate: string
}

/** Options for {@link saml}. */
export interface SamlOptions {
  /** Role for members who join through SAML with no matching group. Default `member`. */
  readonly defaultRole?: string
  /**
   * Roles a connection's role mapping may give. Default `['member', 'admin']`. `owner` is
   * refused unless you list it, so an identity provider can't make someone an owner.
   */
  readonly assignableRoles?: readonly string[]
  /** Turns off creating users at first sign-in. Existing users still sign in. Default off. */
  readonly disableSignUp?: boolean
  /** Most SAML connections per organization, 1 to 50. Default 5. */
  readonly maximumConnections?: number
  /**
   * Members an organization may have before SAML stops adding new ones. Default:
   * `membershipLimit` of the organization plugin.
   */
  readonly membershipLimit?: number
  /** How far the identity provider's clock may drift, in seconds, 0 to 300. Default 60. */
  readonly clockSkew?: number
  /**
   * The oldest assertion accepted, in seconds after it was issued, 60 to 3600. Default 600.
   * The assertion's own `NotOnOrAfter` still applies when it is sooner.
   */
  readonly maxAssertionAge?: number
  /**
   * Keys for signed sign-in requests and single logout, up to 3. The first one signs and the
   * certificates of all are in the metadata, so add a new key last, wait until customers have
   * it, then move it to the front. Without keys nothing is signed and logout stays local.
   */
  readonly signingKeys?: readonly SamlSigningKey[]
}

/** The SAML attributes a connection reads. Each names an attribute in the assertion. */
export interface SamlAttributeMapping {
  /** The user's email. Default: the NameID when it is an email, then common email names. */
  readonly email?: string
  /** The user's display name. Default: common name attributes. */
  readonly name?: string
  /** The groups, for role mapping. No default: groups are read only when you name them. */
  readonly groups?: string
  /** A stable user id to use in place of the NameID, such as an employee number. */
  readonly subject?: string
}

/** A SAML 2.0 connection to an organization's identity provider. */
export interface SamlConnection {
  readonly id: string
  readonly organizationId: string
  /** The id in URLs, such as `acme-okta`. Accounts use the row id, so it is never reused. */
  readonly providerId: string
  readonly name: string
  /** The identity provider's entity id, the `Issuer` its assertions must carry. */
  readonly idpEntityId: string
  /** Where sign-in requests go. */
  readonly idpSsoUrl: string
  /** How they go there: in the URL (`redirect`, the default) or as a form (`post`). */
  readonly idpSsoBinding: 'redirect' | 'post'
  /** Sign sign-in requests. Needs `signingKeys`. */
  readonly signRequests: boolean
  /**
   * The identity provider's HTTP-Redirect single logout URL, or `null` for none. With it,
   * signing out here can sign out there, and the other way round.
   */
  readonly idpSloUrl: string | null
  /**
   * The identity provider's signing certificates, in PEM. Up to four, so a new one can be
   * added before the old one is removed. Any of them may sign.
   */
  readonly idpCertificates: readonly string[]
  /** This app's entity id at the identity provider. Default: the connection's metadata URL. */
  readonly spEntityId: string | null
  /** The NameID format to ask for, or `null` to let the identity provider choose. */
  readonly nameIdFormat: string | null
  readonly attributeMapping: SamlAttributeMapping
  /** Group to role, checked in order. The first group the user is in wins. */
  readonly roleMapping: readonly RoleRule[]
  readonly defaultRole: string | null
  /**
   * Accept sign-ins that start at the identity provider's dashboard. Off by default: such a
   * sign-in can't be tied to this browser, so turn it on only if your users need it.
   */
  readonly allowIdpInitiated: boolean
  /** Where such a sign-in lands: a path or a URL on a trusted origin. `null` means `/`. */
  readonly idpInitiatedURL: string | null
  /**
   * Let the identity provider choose the landing page with `RelayState`. Off by default. Only
   * paths and trusted origins are followed; anything else lands on `idpInitiatedURL`.
   */
  readonly relayStateAsURL: boolean
  /** Also require the whole response to be signed, not only the assertion. Default off. */
  readonly wantResponseSigned: boolean
  readonly enabled: boolean
  readonly createdAt: Date
  readonly updatedAt: Date
}
