import type { ModelDefinition } from '@authward/core'

/** The `trustedDevice` table: one row per device a user chose to trust. */
export const trustedDeviceSchema: Readonly<Record<string, Partial<ModelDefinition>>> = {
  trustedDevice: {
    modelName: 'trustedDevice',
    indexes: [['expiresAt']],
    expires: 'expiresAt',
    fields: {
      userId: {
        type: 'string',
        index: true,
        references: { model: 'user', field: 'id', onDelete: 'cascade' },
      },
      tokenHash: { type: 'string', unique: true, returned: false },
      /** The sign-in settings the device was trusted under. See `securityStamp`. */
      securityStamp: { type: 'string', required: false, returned: false },
      userAgent: { type: 'string', required: false },
      ipAddress: { type: 'string', required: false },
      lastUsedAt: { type: 'date' },
      expiresAt: { type: 'date' },
      createdAt: { type: 'date' },
      updatedAt: { type: 'date' },
    },
  },
}
