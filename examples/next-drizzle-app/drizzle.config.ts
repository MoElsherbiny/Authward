import { existsSync } from 'node:fs'
import { defineConfig } from 'drizzle-kit'
import { getTableName, is, Table } from 'drizzle-orm'
import * as authSchema from './auth-schema'

// Drizzle Kit doesn't read .env.local the way your app does.
if (existsSync('.env.local')) process.loadEnvFile('.env.local')

export default defineConfig({
  dialect: 'turso',
  schema: ['./auth-schema.ts'],
  // Drizzle Kit leaves every other table in the database alone. When you add your own schema
  // files above, add their tables here too, or remove this filter.
  tablesFilter: Object.values(authSchema).flatMap((item) =>
    is(item, Table) ? [getTableName(item)] : [],
  ),
  out: './drizzle',
  dbCredentials: {
    url: process.env.DATABASE_URL ?? '',
    // A local file needs no token.
    ...(process.env.DATABASE_AUTH_TOKEN ? { authToken: process.env.DATABASE_AUTH_TOKEN } : {}),
  },
})
