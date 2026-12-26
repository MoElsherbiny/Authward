import type { User } from '@authward/core'
import type { AccessControl, Role } from '../access/access'

/** An organization row. */
export interface Organization {
  readonly id: string
  readonly name: string
  readonly slug: string
  readonly logo: string | null
  readonly metadata: Readonly<Record<string, unknown>> | null
  readonly settings: OrganizationSettings | null
  /** Users with a verified email on this domain join on sign-in. Set from your server only. */
  readonly autoJoinDomain: string | null
  readonly createdAt: Date
}

/** Per-organization security settings. Owners and admins change them. */
export interface OrganizationSettings {
  /** Members must have two-factor on to open the organization. */
  readonly requireTwoFactor?: boolean | undefined
  /** Members can open the organization only from these IPs or CIDR ranges. */
  readonly ipAllowList?: readonly string[] | undefined
  /** Members must have signed in within this many seconds to open the organization. */
  readonly maxSessionAge?: number | undefined
  /**
   * People whose email is on a domain this organization verified sign in only through its own
   * single sign-on. Owners can still sign in another way, so a broken connection can be fixed.
   * Needs the `sso` plugin, a verified domain and a connection that is on.
   */
  readonly requireSso?: boolean | undefined
}

/** A membership row. `role` is one name or a comma-separated list. */
export interface Member {
  readonly id: string
  readonly organizationId: string
  readonly userId: string
  readonly role: string
  readonly createdAt: Date
}

/** A member with the user's public details. */
export interface MemberWithUser extends Member {
  readonly user: {
    readonly id: string
    readonly name: string
    readonly email: string
    readonly image: string | null
  }
}

/** An invitation row. */
export interface Invitation {
  readonly id: string
  readonly organizationId: string
  readonly email: string
  readonly role: string
  readonly teamId: string | null
  readonly status: 'pending' | 'accepted' | 'rejected' | 'canceled'
  readonly inviterId: string
  readonly expiresAt: Date
  readonly createdAt: Date
}

/** A team row. */
export interface Team {
  readonly id: string
  readonly organizationId: string
  readonly name: string
  readonly createdAt: Date
}

/** A team membership row. `role` is `lead` or `member` unless you use your own names. */
export interface TeamMember {
  readonly id: string
  readonly teamId: string
  readonly userId: string
  readonly role: string
  readonly createdAt: Date
}

/** What `sendInvitationEmail` gets. */
export interface InvitationEmailData {
  readonly id: string
  readonly email: string
  readonly role: string
  readonly organization: Organization
  readonly inviter: { readonly name: string; readonly email: string }
  /** Your accept page with `?invitationId=…`, built from `invitationURL`. */
  readonly url: string
  readonly expiresAt: Date
}

/** Options for {@link organization}. */
export interface OrganizationOptions {
  /** Sends the invitation. Required for invitations; see `invitationEmail` for a template. */
  readonly sendInvitationEmail?: (
    data: InvitationEmailData,
    request: Request,
  ) => void | Promise<void>
  /** Your accept page. The invitation id is added as `invitationId`. Default `/accept-invitation`. */
  readonly invitationURL?: string
  /**
   * The statements custom roles may grant. Pass the access control your `roles` were made
   * with. Default: the built-in statements.
   */
  readonly accessControl?: AccessControl
  /** Roles by name. Default: `owner`, `admin` and `member`. */
  readonly roles?: Readonly<Record<string, Role>>
  /** Role given to the user who creates an organization. Default `owner`. */
  readonly creatorRole?: string
  /** Who can create organizations. Default: every signed-in user. */
  readonly allowUserToCreateOrganization?: boolean | ((user: User) => boolean | Promise<boolean>)
  /** Most organizations one user can create. Default 10. */
  readonly organizationLimit?: number
  /** Most members per organization, invitations included. Default 100. */
  readonly membershipLimit?: number
  /** Most pending invitations per organization. Default 100. */
  readonly invitationLimit?: number
  /** Seconds an invitation works. Default 48 hours. */
  readonly invitationExpiresIn?: number
  /** Role for users who join through `autoJoinDomain`. Default `member`. */
  readonly autoJoinRole?: string
  /**
   * Invitees must have verified their email before they accept. Default true. With `false`,
   * whoever has the invitation id can accept from an account with that email, verified or not,
   * so keep the id out of places other people can read. Unverified users never see a list of
   * their invitations.
   */
  readonly requireEmailVerificationOnInvitation?: boolean
  /** Teams inside organizations. Default on. */
  readonly teams?: { readonly enabled?: boolean; readonly maxTeams?: number }
  /** Which relations imply others, such as `{ document: { viewer: ['editor'] } }`. */
  readonly relations?: RelationRules
  /** Most custom roles per organization. Default 50. */
  readonly maxCustomRoles?: number
  /**
   * Seconds since the last second-factor check (from `twoFactor` step-up) for deleting an
   * organization, making someone an owner and loosening security settings. Default `false`,
   * which asks for a recent sign-in instead (`session.freshAge`).
   */
  readonly stepUpWithin?: number | false
  /**
   * When the only member of an organization deletes their account, delete the organization
   * too. Default `false`: they are asked to delete it or hand it over first.
   */
  readonly deleteEmptyOrganizations?: boolean
}

/**
 * Which relations imply others, per object type. `{ document: { viewer: ['editor'] } }`
 * means an editor of a document is also a viewer.
 */
export type RelationRules = Readonly<Record<string, Readonly<Record<string, readonly string[]>>>>
