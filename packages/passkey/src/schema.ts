import type { ModelDefinition } from '@authward/core'

/** Adds the `passkey` table. */
export const passkeySchema: Readonly<Record<string, Partial<ModelDefinition>>> = {
  passkey: {
    modelName: 'passkey',
    fields: {
      userId: {
        type: 'string',
        index: true,
        references: { model: 'user', field: 'id', onDelete: 'cascade' },
      },
      name: { type: 'string', required: false },
      // Ids can be 1,364 characters, more than MySQL and SQL Server can index.
      credentialId: { type: 'string', returned: false },
      credentialIdHash: { type: 'string', unique: true, returned: false },
      userHandle: { type: 'string', returned: false },
      attestationFormat: { type: 'string', required: false },
      publicKey: { type: 'string', returned: false },
      counter: { type: 'number', returned: false },
      deviceType: { type: 'string' },
      backedUp: { type: 'boolean' },
      transports: { type: 'string', required: false },
      aaguid: { type: 'string', required: false },
      createdAt: { type: 'date' },
      lastUsedAt: { type: 'date', required: false },
    },
  },
}
