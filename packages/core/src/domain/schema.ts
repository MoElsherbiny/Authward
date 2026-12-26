/** Column types a schema field can have. Adapters map them to database types. */
export type FieldType = 'string' | 'number' | 'boolean' | 'date' | 'json'

/**
 * Marks a field that identifies a person without a foreign key to `user`. Deleting a user and
 * the `privacy` plugin's export and erasure follow these marks.
 */
export interface PersonalField {
  /** What the field holds. An email address only counts once the user has verified it. */
  readonly holds: 'user-id' | 'email'
  /**
   * What deleting the person does: `delete` the row (default), `clear` the field and keep the
   * row, or `keep` both, for a table that its own plugin cleans.
   */
  readonly onErase?: 'delete' | 'clear' | 'keep'
  /** The field holds a user id only in rows with these values, such as `{ subjectType: 'user' }`. */
  readonly when?: Readonly<Record<string, string | number | boolean>>
  /** False when the rest of the row is about someone else, so an export leaves the row out. */
  readonly exported?: boolean
}

/** One field of a model. */
export interface FieldDefinition {
  readonly type: FieldType
  /** Whether a value is required. Default true. */
  readonly required?: boolean
  readonly unique?: boolean
  readonly index?: boolean
  readonly references?: {
    readonly model: string
    readonly field: string
    readonly onDelete?: 'cascade' | 'set null' | 'restrict'
  }
  /** False for secrets such as password hashes, which are never returned by the API. */
  readonly returned?: boolean
  /** The column name in the database, when it differs from the field name. */
  readonly fieldName?: string
  /** Whether sign-up accepts a value for this field. Only for extra user fields. */
  readonly input?: boolean
  /** The value stored when none is given, or a function that makes one. */
  readonly defaultValue?: unknown
  /** Set when the field identifies a person and has no foreign key to `user`. */
  readonly personal?: PersonalField
  /**
   * The most characters an indexed text field holds in MySQL and SQL Server, which limit the
   * size of a key. Default 255. Set it when a key spans many fields.
   */
  readonly maxLength?: number
}

/** One model, such as `user`, and the table it maps to. */
export interface ModelDefinition {
  /** The table or collection name. */
  readonly modelName: string
  readonly fields: Readonly<Record<string, FieldDefinition>>
  /** Sets of fields that must be unique together, such as `[['providerId', 'accountId']]`. */
  readonly uniques?: readonly (readonly string[])[]
  /** Sets of fields that queries filter on together. */
  readonly indexes?: readonly (readonly string[])[]
  /**
   * The field that says when a row stops mattering: a date, or milliseconds since 1970 for a
   * number. The clean-up job deletes rows past it.
   */
  readonly expires?: string
}

/** Every model Authward needs, keyed by its logical name. */
export type SchemaDescription = Readonly<Record<string, ModelDefinition>>

const timestamps = {
  createdAt: { type: 'date' },
  updatedAt: { type: 'date' },
} as const satisfies Record<string, FieldDefinition>

const userRef = { model: 'user', field: 'id', onDelete: 'cascade' } as const

/** The four core models: user, session, account and verification. */
export const coreSchema: SchemaDescription = {
  user: {
    modelName: 'user',
    fields: {
      name: { type: 'string' },
      email: { type: 'string', unique: true },
      emailVerified: { type: 'boolean' },
      image: { type: 'string', required: false },
      ...timestamps,
    },
  },
  session: {
    modelName: 'session',
    indexes: [['expiresAt']],
    expires: 'expiresAt',
    fields: {
      userId: { type: 'string', index: true, references: userRef },
      tokenHash: { type: 'string', unique: true, returned: false },
      expiresAt: { type: 'date' },
      ipAddress: { type: 'string', required: false },
      userAgent: { type: 'string', required: false },
      fixedExpiry: { type: 'boolean', required: false },
      ...timestamps,
    },
  },
  account: {
    modelName: 'account',
    uniques: [['providerId', 'accountId']],
    fields: {
      userId: { type: 'string', index: true, references: userRef },
      providerId: { type: 'string' },
      accountId: { type: 'string' },
      passwordHash: { type: 'string', required: false, returned: false },
      passwordHistory: { type: 'json', required: false, returned: false },
      accessToken: { type: 'string', required: false, returned: false },
      refreshToken: { type: 'string', required: false, returned: false },
      idToken: { type: 'string', required: false, returned: false },
      accessTokenExpiresAt: { type: 'date', required: false },
      refreshTokenExpiresAt: { type: 'date', required: false },
      scope: { type: 'string', required: false },
      ...timestamps,
    },
  },
  verification: {
    modelName: 'verification',
    indexes: [['expiresAt']],
    fields: {
      identifier: { type: 'string', index: true },
      valueHash: { type: 'string', unique: true, returned: false },
      expiresAt: { type: 'date' },
      ...timestamps,
    },
  },
}
