import type { ModelDefinition } from '@authward/core'

/** The webhook tables. Secrets are stored encrypted, because signing needs them. */
export const webhooksSchema: Readonly<Record<string, Partial<ModelDefinition>>> = {
  webhookEndpoint: {
    modelName: 'webhookEndpoint',
    fields: {
      organizationId: {
        type: 'string',
        required: false,
        index: true,
        references: { model: 'organization', field: 'id', onDelete: 'cascade' },
      },
      url: { type: 'string' },
      events: { type: 'json' },
      description: { type: 'string', required: false },
      enabled: { type: 'boolean' },
      secret: { type: 'string', returned: false },
      secretStart: { type: 'string' },
      previousSecret: { type: 'string', required: false, returned: false },
      previousSecretExpiresAt: { type: 'date', required: false },
      failures: { type: 'number', defaultValue: 0 },
      disabledReason: { type: 'string', required: false },
      createdAt: { type: 'date' },
      updatedAt: { type: 'date' },
    },
  },
  webhookDelivery: {
    modelName: 'webhookDelivery',
    indexes: [
      ['status', 'nextAttemptAt'],
      ['endpointId', 'createdAt'],
    ],
    fields: {
      endpointId: {
        type: 'string',
        index: true,
        references: { model: 'webhookEndpoint', field: 'id', onDelete: 'cascade' },
      },
      eventType: { type: 'string' },
      // Whose event it is, so erasing a person finds the payloads that name them.
      userId: {
        type: 'string',
        required: false,
        index: true,
        personal: { holds: 'user-id', exported: false },
      },
      actorId: {
        type: 'string',
        required: false,
        index: true,
        personal: { holds: 'user-id', exported: false },
      },
      payload: { type: 'json' },
      status: { type: 'string' },
      attempts: { type: 'number' },
      nextAttemptAt: { type: 'date', required: false },
      leaseUntil: { type: 'date', required: false },
      lastStatus: { type: 'number', required: false },
      lastError: { type: 'string', required: false },
      createdAt: { type: 'date' },
      updatedAt: { type: 'date' },
    },
  },
}
