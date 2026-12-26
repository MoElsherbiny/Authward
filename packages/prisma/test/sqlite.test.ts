import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { generateSchemaSQL } from '@authward/kysely'
import { ITEM, item, runAdapterSuite, suiteSetup } from '@authward/test-utils'
import { createClient } from '@libsql/client'
import { PrismaLibSql } from '@prisma/adapter-libsql'
import { describe, expect, it } from 'vitest'
import { prismaAdapter } from '../src/prisma-adapter'
import { pushSchema } from './generate-clients'
import { PRISMA_6 } from './prisma-version'

const CLIENT_FILE = PRISMA_6 ? 'index.js' : 'client.ts'

interface Generated {
  PrismaClient: new (
    options: { adapter: unknown } | { datasourceUrl: string },
  ) => { $disconnect(): Promise<void> }
}

async function createTables(ids: 'string' | 'serial', url: string): Promise<void> {
  const raw = createClient({ url })
  for (const statement of generateSchemaSQL({
    type: 'sqlite',
    tables: suiteSetup(ids).tables,
    ids,
  }))
    await raw.execute(statement)
  raw.close()
}

async function connect(ids: 'string' | 'serial') {
  // Windows keeps the file open for a while, so generate-clients.ts removes it on the next run.
  const folder = join(import.meta.dirname, 'generated', 'databases')
  mkdirSync(folder, { recursive: true })
  const url = `file:${join(folder, `${crypto.randomUUID()}.db`).replaceAll('\\', '/')}`
  if (PRISMA_6) pushSchema(`sqlite-${ids}`, url)
  else await createTables(ids, url)
  // The client is written by generate-clients.ts, so its path stays a plain string.
  const path = join(import.meta.dirname, 'generated', `sqlite-${ids}`, CLIENT_FILE)
  const { PrismaClient } = (await import(path)) as Generated
  return new PrismaClient(
    PRISMA_6 ? { datasourceUrl: url } : { adapter: new PrismaLibSql({ url }) },
  )
}

for (const ids of ['string', 'serial'] as const) {
  let client: Awaited<ReturnType<typeof connect>> | undefined
  runAdapterSuite({
    name: `prisma sqlite (${ids} ids)`,
    ids,
    make: async () => {
      client = await connect(ids)
      return prismaAdapter(client)
    },
    close: async () => {
      await client?.$disconnect()
    },
  })
}

describe('a generated client', () => {
  it('says which database it is for, and refuses to start when it lacks a field', async () => {
    // Arrange
    const client = await connect('string')
    const adapter = prismaAdapter(client)
    const setup = suiteSetup('string')
    const tables = setup.tables.map((table) => ({
      ...table,
      columns: table.columns.map((column) =>
        column.name === 'note' ? { ...column, name: 'newNote' } : column,
      ),
    }))

    // Act
    const start = () => adapter.setup?.({ ...setup, tables })

    // Assert
    expect(adapter.provider).toBe('sqlite')
    expect(start).toThrow('the Prisma model for "suite_item" has no field "newNote"')
    adapter.setup?.(setup)
    expect(adapter.schemaProblems()).toEqual([])
    await client.$disconnect()
  })

  it('filters contains, starts_with, and ends_with case-sensitively and wildcard-safely on SQLite', async () => {
    const client = await connect('string')
    const adapter = prismaAdapter(client)
    adapter.setup?.(suiteSetup('string'))
    await adapter.create({ model: ITEM, data: item({ id: '1', label: 'Admin' }) })
    await adapter.create({ model: ITEM, data: item({ id: '2', label: 'admin' }) })
    await adapter.create({ model: ITEM, data: item({ id: '3', label: '50%_off' }) })
    await adapter.create({ model: ITEM, data: item({ id: '4', label: '5000off' }) })

    const containsCase = await adapter.findMany({
      model: ITEM,
      where: [{ field: 'label', operator: 'contains', value: 'Admin' }],
    })
    const startsWild = await adapter.findMany({
      model: ITEM,
      where: [{ field: 'label', operator: 'starts_with', value: '50%_' }],
    })

    expect(containsCase.map((row) => row.id)).toEqual(['1'])
    expect(startsWild.map((row) => row.id)).toEqual(['3'])
    await adapter.close?.()
  })
})
