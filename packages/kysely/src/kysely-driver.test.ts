import { ITEM, item, suiteSetup } from '@authward/test-utils'
import {
  DummyDriver,
  Kysely,
  MssqlAdapter,
  MssqlIntrospector,
  MssqlQueryCompiler,
  PostgresAdapter,
  PostgresIntrospector,
  PostgresQueryCompiler,
  type QueryResult,
} from 'kysely'
import { describe, expect, it } from 'vitest'
import type { AnyKysely, LooseDatabase } from './database-type'
import { kyselyDriver } from './kysely-driver'

class RecordingDriver extends DummyDriver {
  readonly queries: Array<{ sql: string; parameters: readonly unknown[] }> = []
  private readonly responses: Array<QueryResult<unknown>>

  constructor(responses: Array<QueryResult<unknown>>) {
    super()
    this.responses = [...responses]
  }

  override async acquireConnection() {
    const queries = this.queries
    const responses = this.responses
    return {
      async executeQuery<R>(compiled: { sql: string; parameters: readonly unknown[] }) {
        queries.push({ sql: compiled.sql, parameters: compiled.parameters })
        return (responses.shift() ?? { rows: [] }) as QueryResult<R>
      },
      async *streamQuery<R>(): AsyncIterableIterator<QueryResult<R>> {},
    }
  }
}

describe('kyselyDriver', () => {
  const setup = suiteSetup('string')
  const itemTable = setup.tables.find((table) => table.name === ITEM)
  if (!itemTable) throw new Error(`Missing table ${ITEM}`)

  it('runs findOne as a single SELECT * ... LIMIT 1 on postgres', async () => {
    // Arrange
    const recorder = new RecordingDriver([{ rows: [{ id: '1', ...item({ label: 'a' }) }] }])
    const db = new Kysely<LooseDatabase>({
      dialect: {
        createAdapter: () => new PostgresAdapter(),
        createDriver: () => recorder,
        createIntrospector: (instance) => new PostgresIntrospector(instance),
        createQueryCompiler: () => new PostgresQueryCompiler(),
      },
    }) as unknown as AnyKysely
    const driver = kyselyDriver(db, 'postgres')

    // Act
    const found = await driver.findOne({
      table: itemTable,
      where: [{ field: 'label', value: 'a' }],
    })

    // Assert
    expect(found?.id).toBe('1')
    expect(recorder.queries).toHaveLength(1)
    expect(recorder.queries[0]?.sql).toMatch(/select \* from "suite_item" where .* limit \$/i)
  })

  it('runs findOne as a single SELECT TOP(1) * on mssql', async () => {
    // Arrange
    const recorder = new RecordingDriver([{ rows: [{ id: '1', ...item({ label: 'a' }) }] }])
    const db = new Kysely<LooseDatabase>({
      dialect: {
        createAdapter: () => new MssqlAdapter(),
        createDriver: () => recorder,
        createIntrospector: (instance) => new MssqlIntrospector(instance),
        createQueryCompiler: () => new MssqlQueryCompiler(),
      },
    }) as unknown as AnyKysely
    const driver = kyselyDriver(db, 'mssql')

    // Act
    const found = await driver.findOne({
      table: itemTable,
      where: [{ field: 'label', value: 'a' }],
    })

    // Assert
    expect(found?.id).toBe('1')
    expect(recorder.queries).toHaveLength(1)
    expect(recorder.queries[0]?.sql).toMatch(/select top\(1\) \* from "suite_item" where/i)
  })

  it('keeps where predicates atomically on UPDATE and returns null when 0 rows match', async () => {
    // Arrange
    const recorder = new RecordingDriver([{ rows: [{ id: '1' }] }, { rows: [] }])
    const db = new Kysely<LooseDatabase>({
      dialect: {
        createAdapter: () => new PostgresAdapter(),
        createDriver: () => recorder,
        createIntrospector: (instance) => new PostgresIntrospector(instance),
        createQueryCompiler: () => new PostgresQueryCompiler(),
      },
    }) as unknown as AnyKysely
    const driver = kyselyDriver(db, 'postgres')

    // Act
    const updated = await driver.update({
      table: itemTable,
      where: [
        { field: 'id', value: '1' },
        { field: 'score', value: 1 },
      ],
      update: { score: 2 },
    })

    // Assert
    expect(updated).toBeNull()
    expect(recorder.queries).toHaveLength(2)
    expect(recorder.queries[1]?.sql).toMatch(
      /update "suite_item" set "score" = \$1 where "id" = \$2 and .*"score" =/i,
    )
    expect(recorder.queries[1]?.sql).toMatch(/returning \*/i)
  })
})
