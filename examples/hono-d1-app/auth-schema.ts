// Written by `npx @authward/cli generate`. Run it again after you change your auth setup.
import { index, integer, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'

export const user = sqliteTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: integer('emailVerified', { mode: 'boolean' }).notNull(),
  image: text('image'),
  createdAt: text('createdAt').notNull(),
  updatedAt: text('updatedAt').notNull(),
  company: text('company'),
})

export const session = sqliteTable(
  'session',
  {
    id: text('id').primaryKey(),
    userId: text('userId')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    tokenHash: text('tokenHash').notNull().unique(),
    expiresAt: text('expiresAt').notNull(),
    ipAddress: text('ipAddress'),
    userAgent: text('userAgent'),
    fixedExpiry: integer('fixedExpiry', { mode: 'boolean' }),
    createdAt: text('createdAt').notNull(),
    updatedAt: text('updatedAt').notNull(),
  },
  (table) => [
    index('session_userId_idx').on(table.userId),
    index('session_expiresAt_idx').on(table.expiresAt),
  ],
)

export const account = sqliteTable(
  'account',
  {
    id: text('id').primaryKey(),
    userId: text('userId')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    providerId: text('providerId').notNull(),
    accountId: text('accountId').notNull(),
    passwordHash: text('passwordHash'),
    passwordHistory: text('passwordHistory', { mode: 'json' }),
    accessToken: text('accessToken'),
    refreshToken: text('refreshToken'),
    idToken: text('idToken'),
    accessTokenExpiresAt: text('accessTokenExpiresAt'),
    refreshTokenExpiresAt: text('refreshTokenExpiresAt'),
    scope: text('scope'),
    createdAt: text('createdAt').notNull(),
    updatedAt: text('updatedAt').notNull(),
  },
  (table) => [
    uniqueIndex('account_providerId_accountId_key').on(table.providerId, table.accountId),
    index('account_userId_idx').on(table.userId),
  ],
)

export const verification = sqliteTable(
  'verification',
  {
    id: text('id').primaryKey(),
    identifier: text('identifier').notNull(),
    valueHash: text('valueHash').notNull().unique(),
    expiresAt: text('expiresAt').notNull(),
    createdAt: text('createdAt').notNull(),
    updatedAt: text('updatedAt').notNull(),
  },
  (table) => [
    index('verification_identifier_idx').on(table.identifier),
    index('verification_expiresAt_idx').on(table.expiresAt),
  ],
)

export const rateLimit = sqliteTable(
  'rateLimit',
  {
    id: text('id').primaryKey(),
    key: text('key').notNull().unique(),
    count: real('count').notNull(),
    resetAt: real('resetAt').notNull(),
  },
  (table) => [index('rateLimit_resetAt_idx').on(table.resetAt)],
)

export const auditEvent = sqliteTable(
  'auditEvent',
  {
    id: text('id').primaryKey(),
    type: text('type').notNull(),
    userId: text('userId'),
    actorId: text('actorId'),
    sessionId: text('sessionId'),
    ipAddress: text('ipAddress'),
    userAgent: text('userAgent'),
    detail: text('detail', { mode: 'json' }),
    createdAt: text('createdAt').notNull(),
    updatedAt: text('updatedAt').notNull(),
    expiresAt: text('expiresAt').notNull(),
    hash: text('hash'),
    prevHash: text('prevHash'),
    prevExpiresAt: text('prevExpiresAt'),
    piiDigest: text('piiDigest'),
    nonce: text('nonce'),
    erasedFields: text('erasedFields'),
    erasedAt: text('erasedAt'),
    erasureHash: text('erasureHash'),
  },
  (table) => [
    index('auditEvent_type_idx').on(table.type),
    index('auditEvent_actorId_idx').on(table.actorId),
    index('auditEvent_createdAt_idx').on(table.createdAt),
    index('auditEvent_expiresAt_idx').on(table.expiresAt),
    index('auditEvent_hash_idx').on(table.hash),
    index('auditEvent_userId_createdAt_idx').on(table.userId, table.createdAt),
  ],
)

export const auditHead = sqliteTable(
  'auditHead',
  {
    id: text('id').primaryKey(),
    chain: text('chain').notNull().unique(),
    owner: text('owner').notNull(),
    hash: text('hash').notNull(),
    hashExpiresAt: text('hashExpiresAt').notNull(),
    signature: text('signature').notNull(),
    createdAt: text('createdAt').notNull(),
    updatedAt: text('updatedAt').notNull(),
  },
  (table) => [index('auditHead_updatedAt_idx').on(table.updatedAt)],
)
