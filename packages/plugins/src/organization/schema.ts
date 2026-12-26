import type { ModelDefinition } from '@authward/core'

const ref = (model: string) =>
  ({
    type: 'string',
    index: true,
    references: { model, field: 'id', onDelete: 'cascade' },
  }) as const

/**
 * The organization tables: organizations, members, people who left, invitations, teams, team members,
 * custom roles, resource relations, and the active organization of each session. Every row
 * below an organization carries its `organizationId`, so one query can never mix tenants.
 */
export const organizationSchema: Readonly<Record<string, Partial<ModelDefinition>>> = {
  organization: {
    modelName: 'organization',
    fields: {
      name: { type: 'string' },
      slug: { type: 'string', unique: true },
      logo: { type: 'string', required: false },
      metadata: { type: 'json', required: false },
      settings: { type: 'json', required: false },
      autoJoinDomain: { type: 'string', required: false, index: true },
      createdBy: {
        type: 'string',
        required: false,
        index: true,
        personal: { holds: 'user-id', onErase: 'clear', exported: false },
      },
      createdAt: { type: 'date' },
      updatedAt: { type: 'date' },
    },
  },
  member: {
    modelName: 'member',
    fields: {
      organizationId: ref('organization'),
      userId: ref('user'),
      role: { type: 'string' },
      createdAt: { type: 'date' },
      updatedAt: { type: 'date' },
    },
    uniques: [['organizationId', 'userId']],
  },
  membershipExclusion: {
    modelName: 'membershipExclusion',
    fields: {
      organizationId: ref('organization'),
      userId: ref('user'),
      createdAt: { type: 'date' },
    },
    uniques: [['organizationId', 'userId']],
  },
  invitation: {
    modelName: 'invitation',
    indexes: [['organizationId', 'status']],
    fields: {
      organizationId: ref('organization'),
      email: { type: 'string', index: true, personal: { holds: 'email' } },
      role: { type: 'string' },
      teamId: { type: 'string', required: false },
      status: { type: 'string' },
      inviterId: { type: 'string', personal: { holds: 'user-id', onErase: 'clear' } },
      expiresAt: { type: 'date' },
      createdAt: { type: 'date' },
      updatedAt: { type: 'date' },
    },
  },
  team: {
    modelName: 'team',
    fields: {
      organizationId: ref('organization'),
      name: { type: 'string' },
      createdAt: { type: 'date' },
      updatedAt: { type: 'date' },
    },
  },
  teamMember: {
    modelName: 'teamMember',
    fields: {
      teamId: ref('team'),
      organizationId: ref('organization'),
      userId: ref('user'),
      role: { type: 'string' },
      createdAt: { type: 'date' },
      updatedAt: { type: 'date' },
    },
    uniques: [['teamId', 'userId']],
  },
  organizationRole: {
    modelName: 'organizationRole',
    fields: {
      organizationId: ref('organization'),
      role: { type: 'string' },
      permission: { type: 'json' },
      createdAt: { type: 'date' },
      updatedAt: { type: 'date' },
    },
    uniques: [['organizationId', 'role']],
  },
  relationship: {
    modelName: 'relationship',
    uniques: [['organizationId', 'objectType', 'objectId', 'relation', 'subjectType', 'subjectId']],
    // MySQL and SQL Server limit the size of a key, so its text columns are kept short.
    fields: {
      organizationId: ref('organization'),
      objectType: { type: 'string', maxLength: 64 },
      objectId: { type: 'string', index: true, maxLength: 128 },
      relation: { type: 'string', maxLength: 64 },
      subjectType: { type: 'string', maxLength: 16 },
      subjectId: {
        type: 'string',
        index: true,
        maxLength: 128,
        personal: { holds: 'user-id', when: { subjectType: 'user' } },
      },
      createdAt: { type: 'date' },
      updatedAt: { type: 'date' },
    },
  },
  activeOrganization: {
    modelName: 'activeOrganization',
    fields: {
      sessionId: { type: 'string', unique: true },
      userId: ref('user'),
      organizationId: { type: 'string', required: false },
      teamId: { type: 'string', required: false },
      createdAt: { type: 'date' },
      updatedAt: { type: 'date' },
    },
  },
}
