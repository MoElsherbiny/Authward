import { suiteTables } from '@authward/test-utils'
import { describe, expect, it } from 'vitest'
import {
  generatePrismaSchema,
  modelName,
  type PrismaProvider,
  type PrismaSchemaOptions,
  relationField,
} from './prisma-schema'

describe('generatePrismaSchema', () => {
  it('maps each table to a model with its columns', () => {
    // Act
    const schema = generatePrismaSchema(suiteTables, { provider: 'postgresql' })

    // Assert
    expect(schema).toContain('model User {\n  id String @id\n')
    expect(schema).toContain('  email String @unique')
    expect(schema).toContain('  happened_at DateTime')
    expect(schema).toContain('  data Json?')
    expect(schema).toContain('  @@map("suite_item")')
    expect(schema).toContain('  @@index([userId])')
  })

  it('writes both sides of every relation', () => {
    // Act
    const schema = generatePrismaSchema(suiteTables, { provider: 'postgresql' })

    // Assert
    expect(schema).toContain(
      '  user User @relation("session_userId", fields: [userId], references: [id], onDelete: Cascade)',
    )
    expect(schema).toContain('  owner User? @relation("suite_item_owner_id"')
    expect(schema).toContain('  session_userId Session[] @relation("session_userId")')
  })

  it('uses integer ids made by the database in serial mode', () => {
    // Act
    const schema = generatePrismaSchema(suiteTables, { provider: 'postgresql', ids: 'serial' })

    // Assert
    expect(schema).toContain('  id Int @id @default(autoincrement())')
    expect(schema).toContain('  userId Int\n')
  })

  it('gives key columns a length on MySQL and SQL Server', () => {
    // Act
    const mysql = generatePrismaSchema(suiteTables, { provider: 'mysql' })
    const mssql = generatePrismaSchema(suiteTables, { provider: 'sqlserver' })

    // Assert
    expect(mysql).toContain('  id String @id @db.VarChar(255)')
    expect(mysql).toContain('  email String @unique @db.VarChar(255)')
    expect(mssql).toContain('  id String @id @db.NVarChar(255)')
  })
})

describe('column types and keys', () => {
  const schema = (provider: PrismaProvider, options: Partial<PrismaSchemaOptions> = {}) =>
    generatePrismaSchema(suiteTables, { provider, ...options })

  it('leaves no text without a native type on MySQL and SQL Server', () => {
    for (const [provider, long, json] of [
      ['mysql', '@db.Text', 'Json?'],
      ['sqlserver', '@db.NVarChar(Max)', 'String? @db.NVarChar(Max)'],
    ] as const) {
      const text = schema(provider)

      const bare = text
        .split('\n')
        .filter((line) => / String\??( |$)/.test(line) && !/@db\./.test(line))
      expect(bare).toEqual([])
      for (const column of ['accessToken', 'refreshToken', 'idToken', 'userAgent'])
        expect(text).toContain(`  ${column} String? ${long}`)
      expect(text).toContain(`  data ${json}`)
    }
  })

  it('writes unique pairs, indexes and defaults', () => {
    const text = schema('postgresql', { schema: 'auth' })

    expect(text).toContain('  @@unique([realm, slot])')
    expect(text).toContain('  @@unique([providerId, accountId])')
    expect(text).toContain('  @@index([active, happened_at])')
    expect(text).toContain('  hits Float @default(0)')
    expect(text).toContain('  tier String @default("it\'s free")')
    expect(text).toContain('  @@schema("auth")')
    expect(schema('mysql')).toContain(
      `  tier String @default(dbgenerated("('it''s free')")) @db.Text`,
    )
    expect(schema('sqlserver')).toContain(
      '  @@unique([realm, slot], where: raw("[realm] IS NOT NULL AND [slot] IS NOT NULL"))',
    )
  })
})

describe('names', () => {
  it('turns table names into model names', () => {
    // Act and assert
    expect(modelName('suite_item')).toBe('SuiteItem')
    expect(modelName('user-sessions')).toBe('UserSessions')
  })

  it('avoids a relation field that clashes with a column', () => {
    // Arrange
    const table = {
      model: 'thing',
      name: 'thing',
      columns: [
        {
          name: 'owner',
          field: 'owner',
          type: 'string',
          required: true,
          unique: false,
          index: false,
          isId: false,
          primaryKey: false,
        },
        {
          name: 'ownerId',
          field: 'ownerId',
          type: 'string',
          required: true,
          unique: false,
          index: false,
          isId: true,
          primaryKey: false,
        },
      ],
    } as const

    // Act and assert
    expect(relationField(table.columns[1], table)).toBe('ownerIdRef')
  })
})
