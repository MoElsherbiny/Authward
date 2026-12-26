import type { ImportedOrganizations } from '../organization-types'
import { field, objectOf, type Row, rowsOf, text, toDate } from './shared'

/** Rows of the tables Better Auth's organization plugin adds. */
export interface BetterAuthOrganizations {
  readonly organizations: readonly Row[]
  readonly members: readonly Row[]
  readonly invitations?: readonly Row[]
  readonly teams?: readonly Row[]
  readonly teamMembers?: readonly Row[]
  /** Roles made at run time. They are listed as dropped: define them as Authward roles. */
  readonly organizationRoles?: readonly Row[]
}

const idOf = (row: Row, camel: string, snake: string): string => String(field(row, camel, snake))

/** Maps Better Auth's organizations for `importOrganizations`. */
export function betterAuthOrganizations(data: BetterAuthOrganizations): ImportedOrganizations {
  const teamMembers = data.teamMembers ?? []
  return {
    organizations: data.organizations.map((row) => ({
      id: String(row.id),
      name: text(row.name) ?? String(row.id),
      slug: text(row.slug),
      logo: text(row.logo),
      metadata: objectOf(row.metadata),
      createdAt: toDate(field(row, 'createdAt', 'created_at')),
    })),
    members: data.members.map((row) => ({
      organizationId: idOf(row, 'organizationId', 'organization_id'),
      userId: idOf(row, 'userId', 'user_id'),
      role: text(row.role) ?? 'member',
      createdAt: toDate(field(row, 'createdAt', 'created_at')),
    })),
    invitations: (data.invitations ?? [])
      .filter((row) => row.status === 'pending')
      .map((row) => ({
        id: text(row.id),
        organizationId: idOf(row, 'organizationId', 'organization_id'),
        email: text(row.email) ?? '',
        role: text(row.role) ?? 'member',
        teamId: text(field(row, 'teamId', 'team_id')),
        inviterId: text(field(row, 'inviterId', 'inviter_id')),
        expiresAt: toDate(field(row, 'expiresAt', 'expires_at')),
      })),
    teams: (data.teams ?? []).map((row) => ({
      id: String(row.id),
      organizationId: idOf(row, 'organizationId', 'organization_id'),
      name: text(row.name) ?? String(row.id),
      userIds: teamMembers
        .filter((item) => idOf(item, 'teamId', 'team_id') === String(row.id))
        .map((item) => idOf(item, 'userId', 'user_id')),
    })),
    dropped: (data.organizationRoles ?? []).map((row) => ({
      organizationId: idOf(row, 'organizationId', 'organization_id'),
      what: 'role' as const,
      which: text(row.role),
      why: 'define it again as an Authward role',
    })),
  }
}

/** Organizations from Clerk's Backend API, in its JSON or its SDK's spelling. */
export interface ClerkOrganizations {
  readonly organizations: readonly Row[]
  readonly memberships: readonly Row[]
  readonly invitations?: readonly Row[]
}

/** Clerk names roles `org:admin`. The part after the colon is the name you know. */
const clerkRole = (value: unknown): string => (text(value) ?? 'member').replace(/^org:/, '')

const clerkOrganizationId = (row: Row): string =>
  String(field(row, 'organizationId', 'organization_id') ?? objectOf(row.organization).id)

/**
 * Maps Clerk's organizations for `importOrganizations`. Clerk has no owner role, so the admin
 * who created an organization becomes its owner.
 */
export function clerkOrganizations(data: ClerkOrganizations): ImportedOrganizations {
  const creators = new Map(
    data.organizations.map((row) => [String(row.id), text(field(row, 'createdBy', 'created_by'))]),
  )
  return {
    organizations: data.organizations.map((row) => ({
      id: String(row.id),
      name: text(row.name) ?? String(row.id),
      slug: text(row.slug),
      logo: text(field(row, 'imageUrl', 'image_url')),
      metadata: objectOf(field(row, 'publicMetadata', 'public_metadata')),
      createdBy: creators.get(String(row.id)),
      createdAt: toDate(field(row, 'createdAt', 'created_at')),
    })),
    members: data.memberships.map((row) => {
      const person = objectOf(field(row, 'publicUserData', 'public_user_data'))
      const organizationId = clerkOrganizationId(row)
      const userId = idOf(person, 'userId', 'user_id')
      const role = clerkRole(row.role)
      const owns = role === 'admin' && creators.get(organizationId) === userId
      return {
        organizationId,
        userId,
        role: owns ? 'owner' : role,
        createdAt: toDate(field(row, 'createdAt', 'created_at')),
      }
    }),
    invitations: (data.invitations ?? [])
      .filter((row) => row.status === undefined || row.status === 'pending')
      .map((row) => ({
        organizationId: clerkOrganizationId(row),
        email: text(field(row, 'emailAddress', 'email_address')) ?? '',
        role: clerkRole(row.role),
        expiresAt: toDate(field(row, 'expiresAt', 'expires_at')),
      })),
  }
}

/** Organizations from Auth0's Management API, with the members of each under `members`. */
export interface Auth0Organizations {
  /** Each with `members: [{ user_id, roles: [{ name }] }]`, from `/organizations/{id}/members`. */
  readonly organizations: readonly Row[]
}

/** Maps Auth0's organizations for `importOrganizations`. Members without a role are `member`. */
export function auth0Organizations(data: Auth0Organizations): ImportedOrganizations {
  return {
    organizations: data.organizations.map((row) => ({
      id: String(row.id),
      name: text(row.display_name) ?? text(row.name) ?? String(row.id),
      slug: text(row.name),
      logo: text(objectOf(row.branding).logo_url),
      metadata: objectOf(row.metadata),
    })),
    members: data.organizations.flatMap((row) =>
      rowsOf(row.members).map((member) => ({
        organizationId: String(row.id),
        userId: String(member.user_id),
        role:
          rowsOf(member.roles)
            .flatMap((role) => text(role.name) ?? [])
            .join(',') || 'member',
      })),
    ),
  }
}
