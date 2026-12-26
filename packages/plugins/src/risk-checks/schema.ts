import type { ModelDefinition } from '@authward/core'

/** The `riskEvent` table: recent sign-ins and failed passwords, to compare new ones with. */
export const riskEventSchema: Readonly<Record<string, Partial<ModelDefinition>>> = {
  riskEvent: {
    modelName: 'riskEvent',
    indexes: [['userId', 'kind', 'createdAt']],
    fields: {
      userId: {
        type: 'string',
        index: true,
        references: { model: 'user', field: 'id', onDelete: 'cascade' },
      },
      kind: { type: 'string' },
      deviceHash: { type: 'string', required: false },
      ipAddress: { type: 'string', required: false },
      country: { type: 'string', required: false },
      latitude: { type: 'number', required: false },
      longitude: { type: 'number', required: false },
      createdAt: { type: 'date' },
      updatedAt: { type: 'date' },
    },
  },
}
