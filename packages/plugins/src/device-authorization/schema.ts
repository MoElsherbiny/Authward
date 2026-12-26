import type { ModelDefinition } from '@authward/core'

/** The model name of a device sign-in waiting for the user. */
export const DEVICE_MODEL = 'deviceCode'

/**
 * The `deviceCode` table. Both codes are stored only as hashes, so a copy of the
 * database can't be used to finish someone's sign-in.
 */
export const deviceSchema: Readonly<Record<string, Partial<ModelDefinition>>> = {
  [DEVICE_MODEL]: {
    modelName: DEVICE_MODEL,
    expires: 'expiresAt',
    indexes: [['expiresAt']],
    fields: {
      deviceCodeHash: { type: 'string', unique: true, returned: false },
      userCodeHash: { type: 'string', unique: true, returned: false },
      clientId: { type: 'string' },
      status: { type: 'string', defaultValue: 'pending' },
      userId: {
        type: 'string',
        required: false,
        index: true,
        references: { model: 'user', field: 'id', onDelete: 'cascade' },
      },
      // The session that approved, which must still be live when the device collects its own.
      sessionId: { type: 'string', required: false },
      // Where the device asked from, so the user can tell someone else's request.
      ipAddress: { type: 'string', required: false },
      userAgent: { type: 'string', required: false },
      interval: { type: 'number' },
      lastPolledAt: { type: 'date', required: false },
      expiresAt: { type: 'date' },
      createdAt: { type: 'date' },
    },
  },
}

/** A stored device sign-in. */
export interface DeviceRow extends Record<string, unknown> {
  readonly id: string
  readonly clientId: string
  readonly status: 'pending' | 'approved' | 'denied'
  readonly userId: string | null
  readonly sessionId: string | null
  readonly ipAddress: string | null
  readonly userAgent: string | null
  readonly interval: number
  readonly lastPolledAt: Date | null
  readonly expiresAt: Date
  readonly createdAt: Date
}
