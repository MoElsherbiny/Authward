import type { ModelDefinition } from '@authward/core'

/**
 * The `consent` table keeps every answer, so you can show what a user agreed to and when.
 * `user.pendingConsent` is a legacy column kept non-writable (`input: false`) so clients and
 * admins can never forge sign-up consents. `user.lastActiveAt` and `user.inactiveNoticeAt`
 * drive the inactive-account rule.
 */
export const privacySchema: Readonly<Record<string, Partial<ModelDefinition>>> = {
  consent: {
    modelName: 'consent',
    indexes: [['userId', 'purpose']],
    fields: {
      userId: {
        type: 'string',
        index: true,
        references: { model: 'user', field: 'id', onDelete: 'cascade' },
      },
      purpose: { type: 'string', index: true },
      version: { type: 'string' },
      granted: { type: 'boolean' },
      ipAddress: { type: 'string', required: false },
      userAgent: { type: 'string', required: false },
      createdAt: { type: 'date', index: true },
      updatedAt: { type: 'date' },
    },
  },
  user: {
    fields: {
      pendingConsent: { type: 'json', required: false, returned: false, input: false },
      lastActiveAt: { type: 'date', required: false, index: true, input: false },
      inactiveNoticeAt: { type: 'date', required: false, returned: false, input: false },
    },
  },
}
