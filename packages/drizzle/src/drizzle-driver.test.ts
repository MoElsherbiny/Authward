import { isAuthwardError, type Row } from '@authward/core'
import { ITEM, item, suiteSetup } from '@authward/test-utils'
import { describe, expect, it } from 'vitest'
import { type DrizzleLike, drizzleDriver } from './drizzle-driver'
import { runtimeTables } from './runtime-tables'
import { mapTables } from './table-map'

function fakeChain(result: unknown) {
  const calls: string[] = []
  const chain: Record<string, unknown> = {
    from() {
      calls.push('from')
      return chain
    },
    where(condition: unknown) {
      calls.push(condition ? 'where:some' : 'where:none')
      return chain
    },
    orderBy() {
      calls.push('orderBy')
      return chain
    },
    limit(n: number) {
      calls.push(`limit:${n}`)
      return chain
    },
    offset() {
      calls.push('offset')
      return chain
    },
    values() {
      calls.push('values')
      return chain
    },
    set() {
      calls.push('set')
      return chain
    },
    returning() {
      calls.push('returning')
      return chain
    },
    $returningId() {
      calls.push('$returningId')
      return chain
    },
    // biome-ignore lint/suspicious/noThenProperty: Drizzle builders are PromiseLike
    then: (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve),
  }
  return { chain, calls }
}

describe('drizzleDriver', () => {
  const setup = suiteSetup('string')
  const itemTable = setup.tables.find((table) => table.name === ITEM)
  if (!itemTable) throw new Error(`Missing table ${ITEM}`)
  const mapped = mapTables(
    setup.tables,
    Object.fromEntries(runtimeTables(setup.tables, 'pg', 'string')),
  )

  it('executes findOne in a single SELECT ... LIMIT 1 query', async () => {
    // Arrange
    const row: Row = { id: 'i1', ...item({ label: 'one' }) }
    let selects = 0
    const db: DrizzleLike = {
      select() {
        selects += 1
        return fakeChain([row]).chain as never
      },
      insert: () => fakeChain([]).chain as never,
      update: () => fakeChain([]).chain as never,
      delete: () => fakeChain([]).chain as never,
    }
    const driver = drizzleDriver(db, { provider: 'pg', tables: mapped, transactions: true })

    // Act
    const found = await driver.findOne({
      table: itemTable,
      where: [{ field: 'label', value: 'one' }],
    })

    // Assert
    expect(selects).toBe(1)
    expect(found?.id).toBe('i1')
  })

  it('returns null on atomic update when 0 rows match the combined predicate', async () => {
    // Arrange
    let updateWhereSeen = false
    const db: DrizzleLike = {
      select: () => fakeChain([{ id: 'i1' }]).chain as never,
      insert: () => fakeChain([]).chain as never,
      update() {
        const built = fakeChain([])
        const origWhere = built.chain.where as (condition: unknown) => unknown
        built.chain.where = (condition: unknown) => {
          updateWhereSeen = Boolean(condition)
          return origWhere(condition)
        }
        return built.chain as never
      },
      delete: () => fakeChain([]).chain as never,
    }
    const pgDriver = drizzleDriver(db, { provider: 'pg', tables: mapped, transactions: true })
    const mysqlDb: DrizzleLike = {
      ...db,
      update: () => fakeChain([{ affectedRows: 0 }]).chain as never,
    }
    const mysqlDriver = drizzleDriver(mysqlDb, {
      provider: 'mysql',
      tables: mapped,
      transactions: true,
    })

    // Act
    const pgResult = await pgDriver.update({
      table: itemTable,
      where: [
        { field: 'id', value: 'i1' },
        { field: 'score', value: 1 },
      ],
      update: { score: 2 },
    })
    const mysqlResult = await mysqlDriver.update({
      table: itemTable,
      where: [
        { field: 'id', value: 'i1' },
        { field: 'score', value: 1 },
      ],
      update: { score: 2 },
    })

    // Assert
    expect(updateWhereSeen).toBe(true)
    expect(pgResult).toBeNull()
    expect(mysqlResult).toBeNull()
  })

  it('throws AuthwardError INTERNAL_ERROR for an unknown table', async () => {
    // Arrange
    const db: DrizzleLike = {
      select: () => fakeChain([]).chain as never,
      insert: () => fakeChain([]).chain as never,
      update: () => fakeChain([]).chain as never,
      delete: () => fakeChain([]).chain as never,
    }
    const driver = drizzleDriver(db, { provider: 'pg', tables: new Map(), transactions: true })

    // Act
    const error = await driver.findOne({ table: itemTable, where: [] }).catch((e: unknown) => e)

    // Assert
    expect(isAuthwardError(error) && error.code).toBe('INTERNAL_ERROR')
  })
})
