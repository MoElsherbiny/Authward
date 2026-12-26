import { join } from 'node:path'
import { generateSchemaSQL } from '@authward/kysely'
import { runAdapterSuite } from '@authward/test-utils'
import { PGlite } from '@electric-sql/pglite'
import { PrismaPGlite } from 'pglite-prisma-adapter'
import { it } from 'vitest'
import { prismaAdapter } from '../src/prisma-adapter'
import { PRISMA_6 } from './prisma-version'

interface Generated {
  PrismaClient: new (options: { adapter: unknown }) => { $disconnect(): Promise<void> }
}

it.skipIf(!PRISMA_6)('leaves PostgreSQL out: the PGlite driver needs Prisma 7', () => {})

for (const ids of PRISMA_6 ? [] : (['string', 'serial'] as const)) {
  const pglite = new PGlite()
  let client: { $disconnect(): Promise<void> } | undefined
  runAdapterSuite({
    name: `prisma postgres (${ids} ids)`,
    ids,
    make: async (setup) => {
      await pglite.exec(
        generateSchemaSQL({ type: 'postgres', tables: setup.tables, ids }).join('\n'),
      )
      // The client is written by generate-clients.ts, so its path stays a plain string.
      const path = join(import.meta.dirname, 'generated', ids, 'client.ts')
      const { PrismaClient } = (await import(path)) as Generated
      client = new PrismaClient({ adapter: new PrismaPGlite(pglite) })
      return prismaAdapter(client)
    },
    close: async () => {
      await client?.$disconnect()
      await pglite.close()
    },
  })
}
