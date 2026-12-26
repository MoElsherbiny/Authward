import type { ModelDefinition } from '@authward/core'

/** Adds the `jwks` table: one row per signing key pair. */
export const jwtSchema: Readonly<Record<string, Partial<ModelDefinition>>> = {
  jwks: {
    modelName: 'jwks',
    indexes: [['alg', 'expiresAt']],
    fields: {
      alg: { type: 'string' },
      publicKey: { type: 'string' },
      privateKey: { type: 'string', returned: false },
      createdAt: { type: 'date' },
      activeAt: { type: 'date' },
      expiresAt: { type: 'date' },
    },
  },
}
