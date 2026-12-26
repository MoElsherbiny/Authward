import type { ModelDefinition } from '@authward/core'

/** The setup link table. Only the SHA-256 hash of each token is stored. */
export const ssoSetupSchema: Readonly<Record<string, Partial<ModelDefinition>>> = {
  ssoSetupLink: {
    modelName: 'ssoSetupLink',
    indexes: [['expiresAt']],
    expires: 'expiresAt',
    fields: {
      organizationId: {
        type: 'string',
        index: true,
        references: { model: 'organization', field: 'id', onDelete: 'cascade' },
      },
      tokenHash: { type: 'string', unique: true },
      createdBy: {
        type: 'string',
        index: true,
        references: { model: 'user', field: 'id', onDelete: 'cascade' },
      },
      expiresAt: { type: 'date' },
      lastUsedAt: { type: 'date', required: false },
      finishedAt: { type: 'date', required: false },
      snapshot: { type: 'string', required: false },
      connectionIds: { type: 'json' },
      scimTokens: { type: 'json' },
      pendingDomains: { type: 'json' },
      createdAt: { type: 'date' },
      updatedAt: { type: 'date' },
    },
  },
}
