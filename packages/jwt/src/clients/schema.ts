import type { ModelDefinition } from '@authward/core'

/** The `oauthClient` table. Only the SHA-256 hash of a client's secret is stored. */
export const clientSchema: Readonly<Record<string, Partial<ModelDefinition>>> = {
  oauthClient: {
    modelName: 'oauthClient',
    fields: {
      name: { type: 'string' },
      clientId: { type: 'string', unique: true },
      secretHash: { type: 'string', returned: false },
      previousSecretHash: { type: 'string', required: false, returned: false },
      previousSecretExpiresAt: { type: 'date', required: false },
      scopes: { type: 'json', required: false },
      resources: { type: 'json', required: false },
      disabled: { type: 'boolean', defaultValue: false },
      expiresAt: { type: 'date', required: false },
      lastUsedAt: { type: 'date', required: false },
      createdAt: { type: 'date' },
      updatedAt: { type: 'date' },
    },
  },
}
