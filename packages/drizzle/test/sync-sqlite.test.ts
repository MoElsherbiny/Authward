import { type Adapter, createAuth } from '@authward/core'
import { generateSchemaSQL } from '@authward/kysely'
import { ITEM, item, runAdapterSuite, suiteSetup } from '@authward/test-utils'
import { describe, expect, it } from 'vitest'
import { drizzleAdapter } from '../src/drizzle-adapter'
import { syncSqliteDrizzle } from './sync-sqlite'

function make(ids: 'string' | 'serial' = 'string') {
  const { db, raw } = syncSqliteDrizzle()
  const setup = suiteSetup(ids)
  for (const statement of generateSchemaSQL({ type: 'sqlite', tables: setup.tables, ids }))
    raw.exec(statement)
  const open = (): Adapter => {
    const adapter = drizzleAdapter(db, { provider: 'sqlite' })
    adapter.setup?.(setup)
    return adapter
  }
  return { adapter: open(), open }
}

for (const ids of ['string', 'serial'] as const)
  runAdapterSuite({
    name: `drizzle better-sqlite3 (${ids} ids)`,
    ids,
    make: () => make(ids).adapter,
  })

describe('transactions on a synchronous SQLite driver', () => {
  const pause = () => new Promise((resolve) => setTimeout(resolve, 5))

  it('keeps other queries out, so a rollback undoes only its own work', async () => {
    // Arrange: two adapters over one connection, as two auth instances would have.
    const { adapter, open } = make()
    const other = open()

    // Act
    const failing = adapter.transaction?.(async (tx) => {
      await tx.create({ model: ITEM, data: item({ code: 'undone' }) })
      await pause()
      throw new Error('stop')
    })
    const outside = other.create({ model: ITEM, data: item({ code: 'kept' }) })
    const parallel = adapter.transaction?.(async (tx) => {
      await tx.create({ model: ITEM, data: item({ code: 'also kept' }) })
    })

    // Assert
    await expect(failing).rejects.toThrow('stop')
    await Promise.all([outside, parallel])
    const rows = await adapter.findMany({ model: ITEM })
    expect(rows.map((row) => row.code).sort()).toEqual(['also kept', 'kept'])
  })

  it('signs a user up, which writes the user and the account in one transaction', async () => {
    // Arrange
    const { adapter } = make()
    const auth = createAuth({
      secret: crypto.randomUUID() + crypto.randomUUID(),
      baseURL: 'http://localhost:3000',
      database: { ...adapter, setup: () => {} },
      emailAndPassword: { enabled: true },
    })

    // Act
    const result = await auth.api.signUpEmail({
      body: { name: 'Ada', email: 'ada@example.com', password: 'a long enough passphrase' },
    })

    // Assert
    expect(result).toMatchObject({ user: { email: 'ada@example.com' } })
    expect(await adapter.count({ model: 'account' })).toBe(1)
  })

  it("uses a Durable Object's own transaction, since it refuses BEGIN", async () => {
    // Arrange
    const { db, raw } = syncSqliteDrizzle()
    const setup = suiteSetup('string')
    raw.exec(generateSchemaSQL({ type: 'sqlite', tables: setup.tables }).join('\n'))
    let transactions = 0
    const storage = {
      transactionSync: () => undefined,
      transaction: async <R>(run: () => Promise<R>): Promise<R> => {
        transactions += 1
        return run()
      },
    }
    const refusesBegin = Object.assign(Object.create(db), {
      $client: storage,
      run: () => {
        throw new Error('BEGIN is not allowed')
      },
    })
    const adapter = drizzleAdapter(refusesBegin, { provider: 'sqlite' })
    adapter.setup?.(setup)

    // Act
    await adapter.transaction?.((tx) => tx.create({ model: ITEM, data: item() }))

    // Assert
    expect(transactions).toBe(1)
    expect(await adapter.count({ model: ITEM })).toBe(1)
  })
})
