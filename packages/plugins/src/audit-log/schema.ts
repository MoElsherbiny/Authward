import type { ModelDefinition } from '@authward/core'

const text = { type: 'string', required: false } as const
/** The plugin clears these itself, so a row stays checkable after the person is gone. */
const person = { ...text, personal: { holds: 'user-id', onErase: 'keep' } } as const

/**
 * `auditEvent` holds the events. `userId` and `actorId` have no foreign key on purpose: the
 * record of what happened to an account outlives the account until it expires. `hash`,
 * `prevHash`, `prevExpiresAt` and `piiDigest` make the log tamper-evident; `erasedFields`,
 * `erasedAt` and `erasureHash` sign what a data request cleared.
 *
 * `auditHead` holds the newest hash of each chain, so deleting the newest rows shows too.
 */
export const auditEventSchema: Readonly<Record<string, Partial<ModelDefinition>>> = {
  auditEvent: {
    modelName: 'auditEvent',
    expires: 'expiresAt',
    indexes: [['userId', 'createdAt']],
    fields: {
      type: { type: 'string', index: true },
      userId: { ...person, index: true },
      actorId: { ...person, index: true },
      sessionId: text,
      ipAddress: text,
      userAgent: text,
      detail: { type: 'json', required: false },
      createdAt: { type: 'date', index: true },
      updatedAt: { type: 'date' },
      expiresAt: { type: 'date', index: true },
      // Nullable on purpose: a stripped signature must be reported, not hidden by a constraint.
      hash: { ...text, index: true },
      prevHash: text,
      prevExpiresAt: { type: 'date', required: false },
      piiDigest: text,
      nonce: text,
      erasedFields: text,
      erasedAt: { type: 'date', required: false },
      erasureHash: text,
    },
  },
  auditHead: {
    modelName: 'auditHead',
    fields: {
      chain: { type: 'string', unique: true },
      owner: { type: 'string' },
      hash: { type: 'string' },
      hashExpiresAt: { type: 'date' },
      signature: { type: 'string', returned: false },
      createdAt: { type: 'date' },
      updatedAt: { type: 'date', index: true },
    },
  },
}
