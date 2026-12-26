import { ITEM, suiteSetup } from '@authward/test-utils'
import { drizzle } from 'drizzle-orm/mysql-proxy'
import { describe, expect, it } from 'vitest'
import { drizzleAdapter } from '../src/drizzle-adapter'

function recording(answer: unknown) {
  const queries: { sql: string; params: unknown[] }[] = []
  const db = drizzle(async (sql, params, method) => {
    queries.push({ sql, params })
    return { rows: method === 'execute' ? (answer as never) : [] }
  })
  const adapter = drizzleAdapter(db, { provider: 'mysql', transactions: false })
  adapter.setup?.(suiteSetup('string'))
  return { adapter, queries }
}

const where = [{ field: 'code', value: 'a' }]

describe('drizzle on MySQL', () => {
  it.each([
    ['mysql2', [{ affectedRows: 2 }]],
    ['PlanetScale', { 0: {}, rowsAffected: 2 }],
    ['TiDB Serverless', [{ rowsAffected: 2 }]],
    ['numAffectedRows', { 0: {}, numAffectedRows: 2n }],
  ])('reads the number of changed rows from %s', async (_name, answer) => {
    const { adapter } = recording(answer)

    expect(await adapter.deleteMany({ model: ITEM, where })).toBe(2)
  })

  it('refuses a driver that does not say how many rows changed', async () => {
    const { adapter } = recording([{}])

    await expect(adapter.deleteMany({ model: ITEM, where })).rejects.toMatchObject({
      code: 'INTERNAL_ERROR',
      message: expect.stringContaining('how many rows changed'),
    })
  })

  it('compares text by its bytes as well, since the default collation ignores accents', async () => {
    // Arrange
    const { adapter, queries } = recording([])

    // Act
    await adapter.findMany({
      model: ITEM,
      where: [...where, { field: 'label', value: ['b'], operator: 'in' }],
    })
    await adapter.findMany({ model: ITEM, where: [{ field: 'score', value: 1 }] })

    // Assert
    expect(queries[0]?.sql).toContain(
      '`suite_item`.`code` = ? and convert(`suite_item`.`code` using utf8mb4) collate utf8mb4_bin = ?',
    )
    expect(queries[0]?.sql).toContain('collate utf8mb4_bin in (?)')
    expect(queries[0]?.params).toEqual(['a', 'a', 'b', 'b'])
    expect(queries[1]?.sql).not.toContain('collate')
  })

  it('adds in one statement', async () => {
    // Arrange
    const { adapter, queries } = recording([{ affectedRows: 1 }])

    // Act
    const changed = await adapter.increment?.({
      model: ITEM,
      where,
      field: 'hits',
      amount: 2,
      update: { note: 'x' },
    })

    // Assert
    expect(changed).toBe(1)
    expect(queries[0]?.sql).toContain('`hits` = coalesce(`suite_item`.`hits`, 0) + ?')
  })
})
