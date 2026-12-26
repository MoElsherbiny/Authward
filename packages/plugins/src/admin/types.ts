import type { Role } from '../access/access'
import type { AdminStatements } from './access'

/** Options for {@link admin}. */
export interface AdminOptions {
  /** Roles by name. Default `admin` (every permission) and `user` (none). */
  readonly roles?: Readonly<Record<string, Role<AdminStatements>>>
  /** The role a new user gets. Default `user`. */
  readonly defaultRole?: string
  /** Users who have every admin permission whatever their role, such as the first owner. */
  readonly adminUserIds?: readonly string[]
  /** How long an impersonation lasts, in seconds, from 60 to 86400. Default 3600. */
  readonly impersonationSessionDuration?: number
  /** Let admins impersonate users who also hold admin permissions. Default false. */
  readonly allowImpersonatingAdmins?: boolean
  /**
   * Extra auth routes an impersonating admin may call with POST. By default only signing
   * out, stopping, permission checks and choosing the open organization or team are allowed.
   * Routes that add a way in, grant access or change the account can never be opened: such an
   * entry, or one that is no route at all, fails at start-up.
   */
  readonly impersonationAllowedPaths?: readonly string[]
  /**
   * Seconds since the admin's last second-factor check (from `twoFactor` step-up) for risky
   * actions: impersonating, setting a password, changing a role and deleting a user.
   * Default 600 seconds. Explicit `false` selects a fresh session instead.
   */
  readonly stepUpWithin?: number | false
}

/** Options with defaults filled in. */
export interface ResolvedAdmin {
  readonly roles: Readonly<Record<string, Pick<Role, 'statements'>>>
  readonly defaultRole: string
  readonly adminUserIds: ReadonlySet<string>
  readonly impersonationSeconds: number
  readonly allowImpersonatingAdmins: boolean
  readonly impersonationAllowedPaths: ReadonlySet<string>
  readonly stepUpWithin: number | false
}

/** A user as the admin API shows it. */
export interface AdminUser {
  readonly id: string
  readonly name: string
  readonly email: string
  readonly emailVerified: boolean
  readonly image: string | null
  readonly role: string | null
  readonly banned: boolean | null
  readonly banReason: string | null
  readonly banExpires: Date | null
  readonly createdAt: Date
  readonly updatedAt: Date
  readonly [key: string]: unknown
}

/** One page of users. */
export interface UserPage {
  readonly users: AdminUser[]
  readonly total: number
  readonly limit: number
  readonly offset: number
}
