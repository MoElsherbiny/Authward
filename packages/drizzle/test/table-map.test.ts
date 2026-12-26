import { suiteTables } from '@authward/test-utils'
import { pgTable, text } from 'drizzle-orm/pg-core'
import { describe, expect, it } from 'vitest'
import { runtimeTables } from '../src/runtime-tables'
import { mapTables, schemaProblems } from '../src/table-map'
import { likePattern } from '../src/where'

const users = pgTable('user', {
  id: text('id').primaryKey(),
  emailVerified: text('email_verified'),
})

describe('mapTables', () => {
  it('maps database column names to Drizzle property names and back', () => {
    // Arrange
    const user = suiteTables.filter((table) => table.name === 'user')

    // Act
    const mapped = mapTables(user, { users, unrelated: 42 }).get('user')

    // Assert
    expect(mapped?.toProperties({ email_verified: 'x', other: 1 })).toEqual({
      emailVerified: 'x',
      other: 1,
    })
    expect(mapped?.toColumns({ emailVerified: 'x' })).toEqual({ email_verified: 'x' })
    expect(() => mapped?.column('missing')).toThrow('has no column "missing"')
  })

  it('names the tables and columns the schema lacks', () => {
    const problems = schemaProblems(suiteTables, { users })

    expect(problems).toContain('no Drizzle table is named "session"')
    expect(problems).toContain('the Drizzle table "user" has no column "email"')
    expect(
      schemaProblems(suiteTables, Object.fromEntries(runtimeTables(suiteTables, 'pg', 'string'))),
    ).toEqual([])
  })

  it('builds a table for every definition at run time', () => {
    for (const provider of ['pg', 'mysql', 'sqlite'] as const)
      expect(runtimeTables(suiteTables, provider, 'serial').size).toBe(suiteTables.length)
  })

  it('escapes LIKE wildcards', () => {
    expect(likePattern('5%_!', '', '%')).toBe('5!%!_!!%')
  })
})
