import { defineConfig } from 'drizzle-kit'
import { getTableName, is, Table } from 'drizzle-orm'
import * as authSchema from './auth-schema'

export default defineConfig({
  dialect: 'sqlite',
  schema: ['./auth-schema.ts'],
  // Drizzle Kit leaves every other table in the database alone. When you add your own schema
  // files above, add their tables here too, or remove this filter.
  tablesFilter: Object.values(authSchema).flatMap((item) =>
    is(item, Table) ? [getTableName(item)] : [],
  ),
  out: './drizzle',
})
