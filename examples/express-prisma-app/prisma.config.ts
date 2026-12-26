import { existsSync } from 'node:fs'
import { defineConfig } from 'prisma/config'

// Prisma doesn't read env files by itself.
if (existsSync('.env')) process.loadEnvFile('.env')

export default defineConfig({
  // A folder, so your models and auth.prisma can sit side by side.
  schema: 'prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url: process.env.DATABASE_URL ?? 'file:./prisma/dev.db' },
})
