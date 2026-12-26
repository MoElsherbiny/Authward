import type { ModelDefinition } from '../domain/schema'

/** The table for `storage: 'database'`. Added to the schema only with that storage. */
export const rateLimitModel: Readonly<Record<string, Partial<ModelDefinition>>> = {
  rateLimit: {
    modelName: 'rateLimit',
    indexes: [['resetAt']],
    expires: 'resetAt',
    fields: {
      key: { type: 'string', unique: true },
      count: { type: 'number' },
      resetAt: { type: 'number' },
    },
  },
}
