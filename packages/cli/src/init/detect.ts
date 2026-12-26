import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { CliError, type PackageManager } from '../io'
import { type DrizzleProject, readDrizzle } from './drizzle-project'
import { type Layout, readLayout } from './layout'
import type { Database, Framework, Orm } from './options'
import { type PrismaProject, readPrisma } from './prisma'

/** What `init` learns from the project before it asks anything. */
export interface Project {
  /** Every direct dependency with its version range. */
  readonly dependencies: ReadonlyMap<string, string>
  readonly manager: PackageManager
  readonly framework: Framework | undefined
  readonly database: Database | undefined
  readonly orm: Orm | undefined
  readonly prisma: PrismaProject
  readonly drizzle: DrizzleProject | undefined
  readonly layout: Layout
}

const LOCKFILES: readonly [string, PackageManager][] = [
  ['pnpm-lock.yaml', 'pnpm'],
  ['bun.lock', 'bun'],
  ['bun.lockb', 'bun'],
  ['yarn.lock', 'yarn'],
  ['package-lock.json', 'npm'],
]

// The first match wins, so the more specific frameworks come first.
const FRAMEWORK_SIGNS: readonly [string, Framework][] = [
  ['koa', 'koa'],
  ['elysia', 'elysia'],
  ['@adonisjs/core', 'adonisjs'],
  ['@sveltejs/kit', 'sveltekit'],
  ['astro', 'astro'],
  ['nuxt', 'nuxt'],
  ['@builder.io/qwik-city', 'qwik'],
  ['@solidjs/start', 'solid-start'],
  ['@tanstack/react-start', 'tanstack-start'],
  ['react-router', 'react-router'],
  ['@remix-run/node', 'react-router'],
  ['next', 'next'],
  ['@nestjs/core', 'nestjs'],
  ['wrangler', 'cloudflare'],
  ['hono', 'hono'],
  ['fastify', 'fastify'],
  ['express', 'express'],
]

const DATABASE_SIGNS: readonly [string, Database][] = [
  ['pg', 'postgres'],
  ['postgres', 'postgres'],
  ['@neondatabase/serverless', 'postgres'],
  ['@supabase/supabase-js', 'postgres'],
  ['mysql2', 'mysql'],
  ['better-sqlite3', 'sqlite'],
  ['@libsql/client', 'turso'],
  ['libsql', 'turso'],
  ['mongodb', 'mongodb'],
]

const ORM_SIGNS: readonly [string, Orm][] = [
  ['prisma', 'prisma'],
  ['@prisma/client', 'prisma'],
  ['drizzle-orm', 'drizzle'],
  ['kysely', 'kysely'],
]

/** The database an existing Prisma schema or Drizzle config names. */
const PROVIDERS: Readonly<Record<string, Database>> = {
  postgresql: 'postgres',
  postgres: 'postgres',
  cockroachdb: 'postgres',
  mysql: 'mysql',
  sqlite: 'sqlite',
  sqlserver: 'sqlserver',
  turso: 'turso',
}

function managerFromField(field: unknown): PackageManager | undefined {
  if (typeof field !== 'string') return undefined
  const name = field.split('@')[0]
  return name === 'npm' || name === 'pnpm' || name === 'yarn' || name === 'bun' ? name : undefined
}

function readManifest(cwd: string): Record<string, unknown> {
  const path = join(cwd, 'package.json')
  if (!existsSync(path)) {
    throw new CliError('No package.json here. Run `npx @authward/cli init` in your project folder.')
  }
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'))
    if (parsed && typeof parsed === 'object') return parsed as Record<string, unknown>
  } catch {
    // Reported below.
  }
  throw new CliError('package.json could not be read as JSON.')
}

function ranges(value: unknown): [string, string][] {
  if (!value || typeof value !== 'object') return []
  return Object.entries(value).map(([name, range]) => [name, String(range)])
}

function firstMatch<T>(
  signs: readonly [string, T][],
  dependencies: ReadonlyMap<string, string>,
): T | undefined {
  return signs.find(([dependency]) => dependencies.has(dependency))?.[1]
}

/** Reads package.json, the lockfile and ORM configs to guess what the project uses. */
export function detectProject(cwd: string): Project {
  const manifest = readManifest(cwd)
  const dependencies = new Map([
    ...ranges(manifest.devDependencies),
    ...ranges(manifest.dependencies),
  ])
  const locked = LOCKFILES.find(([file]) => existsSync(join(cwd, file)))?.[1]
  const prisma = readPrisma(cwd, dependencies)
  const drizzle = readDrizzle(cwd)
  const orm = firstMatch(ORM_SIGNS, dependencies)
  // The ORM's own config names the database, which a driver package can only hint at.
  const named = orm === 'prisma' ? prisma.provider : drizzle?.dialect
  return {
    dependencies,
    manager: managerFromField(manifest.packageManager) ?? locked ?? 'npm',
    framework: firstMatch(FRAMEWORK_SIGNS, dependencies),
    database: PROVIDERS[named ?? ''] ?? firstMatch(DATABASE_SIGNS, dependencies),
    orm,
    prisma,
    drizzle,
    layout: readLayout(cwd),
  }
}
