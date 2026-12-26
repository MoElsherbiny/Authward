import type { ModelDefinition } from '@authward/core'

/** The `apiKey` table. Only the key's SHA-256 hash is stored; `start` is safe to show. */
export const apiKeySchema: Readonly<Record<string, Partial<ModelDefinition>>> = {
  apiKey: {
    modelName: 'apiKey',
    fields: {
      userId: {
        type: 'string',
        required: false,
        index: true,
        references: { model: 'user', field: 'id', onDelete: 'cascade' },
      },
      // Not a foreign key: the organization plugin may not be there. Its rows go with it.
      organizationId: { type: 'string', required: false, index: true },
      createdBy: {
        type: 'string',
        required: false,
        personal: { holds: 'user-id', onErase: 'clear' },
      },
      name: { type: 'string' },
      start: { type: 'string' },
      keyHash: { type: 'string', unique: true, returned: false },
      previousKeyHash: { type: 'string', required: false, index: true, returned: false },
      previousExpiresAt: { type: 'date', required: false },
      permissions: { type: 'json', required: false },
      enabled: { type: 'boolean', defaultValue: true },
      disabledBy: { type: 'string', required: false },
      expiresAt: { type: 'date', required: false },
      lastUsedAt: { type: 'date', required: false },
      requestCount: { type: 'number', defaultValue: 0 },
      rateLimitWindow: { type: 'number', required: false },
      rateLimitMax: { type: 'number', required: false },
      windowStart: { type: 'date', required: false },
      windowCount: { type: 'number', defaultValue: 0 },
      createdAt: { type: 'date' },
      updatedAt: { type: 'date' },
    },
  },
}
