/** An organization from another system. */
export interface ImportedOrganization {
  /** Kept, so your own tables still point to it. */
  readonly id: string
  readonly name: string
  /** Made from the name when the old system has none. */
  readonly slug?: string | undefined
  readonly logo?: string | null | undefined
  readonly metadata?: Readonly<Record<string, unknown>> | null | undefined
  readonly createdBy?: string | undefined
  readonly createdAt?: Date | undefined
}

/** Someone's place in an organization. */
export interface ImportedMember {
  readonly organizationId: string
  readonly userId: string
  readonly role: string
  readonly createdAt?: Date | undefined
}

/** An invitation nobody answered yet. */
export interface ImportedInvitation {
  readonly id?: string | undefined
  readonly organizationId: string
  readonly email: string
  readonly role: string
  readonly teamId?: string | undefined
  readonly inviterId?: string | undefined
  readonly expiresAt?: Date | undefined
}

/** A team inside an organization, with its members' user ids. */
export interface ImportedTeam {
  readonly id: string
  readonly organizationId: string
  readonly name: string
  readonly userIds: readonly string[]
}

/** Organizations and who is in them, in the shape every source is mapped to. */
export interface ImportedOrganizations {
  readonly organizations: readonly ImportedOrganization[]
  readonly members: readonly ImportedMember[]
  readonly invitations?: readonly ImportedInvitation[]
  readonly teams?: readonly ImportedTeam[]
  /** What the source held that has no place here, such as its own role definitions. */
  readonly dropped?: readonly DroppedOrganizationData[]
}

/** Something that was not imported, and why. */
export interface DroppedOrganizationData {
  readonly organizationId: string
  readonly what: 'organization' | 'member' | 'invitation' | 'team' | 'team-member' | 'role'
  /** The user id, address, team or role it is about. */
  readonly which?: string | undefined
  readonly why: string
}

/** What `importOrganizations` did. */
export interface OrganizationImportResult {
  readonly organizations: number
  readonly members: number
  readonly invitations: number
  readonly teams: number
  readonly dropped: readonly DroppedOrganizationData[]
  readonly failed: readonly { readonly organizationId: string; readonly error: string }[]
  /** Organizations that arrived without an owner. Their first admin became one, if any. */
  readonly withoutOwner: readonly string[]
}

/** Options for `importOrganizations`. */
export interface OrganizationImportOptions {
  /** Check and count, writing nothing. */
  readonly dryRun?: boolean
  /** Turns an old role into yours. Return `null` to leave the person out. Default: kept. */
  readonly mapRole?: (role: string) => string | null
  /** The role that owns an organization, as in the plugin's `creatorRole`. Default `owner`. */
  readonly ownerRole?: string
}
