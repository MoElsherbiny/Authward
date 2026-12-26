import type { ModelDefinition } from '@authward/core'

/**
 * Adds `twoFactorEnabled` to users and the `twoFactor` table, and counts step-up tries on
 * verification rows.
 */
export const twoFactorSchema: Readonly<Record<string, Partial<ModelDefinition>>> = {
  user: {
    fields: {
      twoFactorEnabled: { type: 'boolean', required: false, defaultValue: false, input: false },
    },
  },
  verification: { fields: { attempts: { type: 'number', required: false, returned: false } } },
  twoFactor: {
    modelName: 'twoFactor',
    fields: {
      userId: {
        type: 'string',
        unique: true,
        references: { model: 'user', field: 'id', onDelete: 'cascade' },
      },
      secret: { type: 'string', required: false, returned: false },
      backupCodes: { type: 'json', returned: false },
      methods: { type: 'json', required: false, returned: false },
      totpConfirmedAt: { type: 'date', required: false },
      /** An authenticator being set up while the current one keeps working, encrypted. */
      pendingSetup: { type: 'string', required: false, returned: false },
      lastTotpStep: { type: 'number', required: false, returned: false },
      createdAt: { type: 'date' },
      updatedAt: { type: 'date' },
    },
  },
}
