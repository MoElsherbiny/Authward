import { ITEM, item, suiteSetup } from '@authward/test-utils'
import {
  type CompiledQuery,
  DummyDriver,
  Kysely,
  MysqlAdapter,
  MysqlIntrospector,
  MysqlQueryCompiler,
} from 'kysely'
import { describe, expect, it } from 'vitest'
import { kyselyAdapter } from './kysely-adapter'

describe('dates on MySQL', () => {
  it('are written and read as UTC text, whatever zone the pool uses', async () => {
    // Arrange
    const queries: CompiledQuery[] = []
    const stored = { id: '1', ...item(), happened_at: '2026-10-25T00:30:00.123000Z' }
    class Recorder extends DummyDriver {
      override async acquireConnection() {
        const connection = await super.acquireConnection()
        return Object.assign(connection, {
          executeQuery: async (query: CompiledQuery) => {
            queries.push(query)
            return { rows: [stored] as never[], numAffectedRows: 1n }
          },
        })
      }
    }
    const db = new Kysely({
      dialect: {
        createAdapter: () => new MysqlAdapter(),
        createDriver: () => new Recorder(),
        createIntrospector: (instance) => new MysqlIntrospector(instance),
        createQueryCompiler: () => new MysqlQueryCompiler(),
      },
    })
    const adapter = kyselyAdapter(db, { type: 'mysql' })
    adapter.setup?.(suiteSetup('string'))
    const at = new Date('2026-10-25T00:30:00.123Z')

    // Act
    await adapter.create({ model: ITEM, data: { ...item(), id: '1', happened_at: at } })
    const [row] = await adapter.findMany({
      model: ITEM,
      where: [{ field: 'happened_at', value: [at], operator: 'in' }],
      sortBy: { field: 'happened_at', direction: 'desc' },
    })

    // Assert
    const [insert, , select] = queries
    expect(insert?.parameters).toContain('2026-10-25 00:30:00.123')
    expect(select?.parameters).toEqual(['2026-10-25 00:30:00.123'])
    expect(select?.sql).toContain(
      "date_format(`suite_item`.`happened_at`, '%Y-%m-%dT%H:%i:%s.%fZ')",
    )
    expect(select?.sql).toContain('order by `suite_item`.`happened_at` desc, `suite_item`.`id`')
    expect(row?.happened_at).toEqual(at)
  })
})
