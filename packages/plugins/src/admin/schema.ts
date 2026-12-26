import type { ModelDefinition } from '@authward/core'

/**
 * Admin fields on `user`, never taken from a sign-up or update body, and the
 * `impersonation` table that marks a session an admin started as another user. New users
 * get `defaultRole`.
 */
export function adminSchema(
  defaultRole: string,
): Readonly<Record<string, Partial<ModelDefinition>>> {
  return {
    user: {
      fields: {
        role: { type: 'string', required: false, input: false, defaultValue: defaultRole },
        banned: { type: 'boolean', required: false, input: false, defaultValue: false },
        banReason: { type: 'string', required: false, input: false },
        banExpires: { type: 'date', required: false, input: false },
      },
    },
    impersonation: {
      modelName: 'impersonation',
      // No `expires`: a row past its end still marks its session as an admin's.
      fields: {
        sessionId: { type: 'string', unique: true },
        // Kept here: the plugin ends the admin's impersonations first, then deletes the rows.
        adminId: {
          type: 'string',
          index: true,
          personal: { holds: 'user-id', onErase: 'keep' },
        },
        adminSessionId: { type: 'string', required: false },
        userId: { type: 'string', index: true, personal: { holds: 'user-id' } },
        expiresAt: { type: 'date' },
        createdAt: { type: 'date' },
        updatedAt: { type: 'date' },
      },
    },
  }
}
