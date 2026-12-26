import type { ModelDefinition } from '@authward/core'

const organizationRef = {
  type: 'string',
  index: true,
  references: { model: 'organization', field: 'id', onDelete: 'cascade' },
} as const

/** The SCIM tables. Every row carries its `organizationId`, so tenants never mix. */
export const scimSchema: Readonly<Record<string, Partial<ModelDefinition>>> = {
  scimToken: {
    modelName: 'scimToken',
    fields: {
      organizationId: organizationRef,
      name: { type: 'string' },
      tokenHash: { type: 'string', unique: true },
      start: { type: 'string' },
      expiresAt: { type: 'date' },
      lastUsedAt: { type: 'date', required: false },
      createdAt: { type: 'date' },
    },
  },
  scimUser: {
    modelName: 'scimUser',
    // Not unique by user: a removed link stays when the directory uses a new userName.
    fields: {
      organizationId: organizationRef,
      userId: {
        type: 'string',
        index: true,
        references: { model: 'user', field: 'id', onDelete: 'cascade' },
      },
      userName: { type: 'string', index: true },
      externalId: { type: 'string', required: false },
      displayName: { type: 'string', required: false },
      active: { type: 'boolean' },
      removed: { type: 'boolean' },
      createdAt: { type: 'date' },
      updatedAt: { type: 'date' },
    },
    uniques: [
      ['organizationId', 'userId'],
      ['organizationId', 'userName'],
    ],
  },
  scimGroup: {
    modelName: 'scimGroup',
    fields: {
      organizationId: organizationRef,
      displayName: { type: 'string', index: true },
      externalId: { type: 'string', required: false },
      createdAt: { type: 'date' },
      updatedAt: { type: 'date' },
    },
    uniques: [['organizationId', 'displayName']],
  },
  scimGroupMember: {
    modelName: 'scimGroupMember',
    fields: {
      organizationId: organizationRef,
      groupId: {
        type: 'string',
        index: true,
        references: { model: 'scimGroup', field: 'id', onDelete: 'cascade' },
      },
      userId: {
        type: 'string',
        index: true,
        references: { model: 'user', field: 'id', onDelete: 'cascade' },
      },
    },
    uniques: [['groupId', 'userId']],
  },
}
