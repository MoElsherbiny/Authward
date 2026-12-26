import type { Answers, Database, Framework, Orm, Ui } from './options'
import { PRISMA } from './prisma'

/** The packages `init` installs for a set of answers. */
export interface PackagePlan {
  readonly packages: readonly string[]
  readonly devPackages: readonly string[]
}

const FRAMEWORK_PACKAGES: Readonly<Record<Framework, readonly string[]>> = {
  koa: ['@authward/koa'],
  elysia: ['@authward/elysia'],
  adonisjs: ['@authward/adonisjs'],
  sveltekit: ['@authward/sveltekit'],
  astro: ['@authward/astro'],
  nuxt: ['@authward/nuxt'],
  qwik: ['@authward/qwik'],
  'solid-start': ['@authward/solid-start'],
  'tanstack-start': ['@authward/tanstack-start'],
  'react-router': ['@authward/react-router'],
  next: ['@authward/next'],
  hono: ['@authward/hono', 'hono'],
  cloudflare: ['hono'],
  express: ['@authward/node', 'express'],
  node: ['@authward/node'],
  fastify: ['@authward/fastify', 'fastify'],
  nestjs: ['@authward/nestjs'],
}

// The kits' styles and helpers come from ui-core, which your app imports itself. pnpm hides
// packages you don't list, so it has to be installed by name.
const UI_BASE = ['@authward/ui-core', '@authward/client']

const UI_PACKAGES: Readonly<Record<Ui, readonly string[]>> = {
  none: [],
  react: ['@authward/react-ui', ...UI_BASE],
  vue: ['@authward/vue-ui', ...UI_BASE],
  solid: ['@authward/solid-ui', ...UI_BASE],
  svelte: ['@authward/svelte-ui', ...UI_BASE],
  angular: ['@authward/angular-ui', ...UI_BASE],
  native: ['@authward/native-ui', '@authward/expo', ...UI_BASE],
}

/** The database driver each ORM talks through. D1 needs none: the Worker binding is the driver. */
const DRIVERS: Readonly<Record<Database, readonly string[]>> = {
  postgres: ['pg'],
  mysql: ['mysql2'],
  sqlite: ['better-sqlite3'],
  turso: ['@libsql/client'],
  sqlserver: [],
  d1: [],
  mongodb: ['mongodb'],
  memory: [],
}

const DRIVER_TYPES: Readonly<Partial<Record<Database, string>>> = {
  postgres: '@types/pg',
  sqlite: '@types/better-sqlite3',
}

/**
 * The releases the generated code and the adapters are tested with. A newer major could
 * break both, so these are installed by version. No `^` here: Windows shells drop it.
 */
export const TESTED: Readonly<Record<string, string>> = {
  'drizzle-orm': '0.45',
  'drizzle-kit': '0.31',
  kysely: '0.29',
  '@libsql/kysely-libsql': '0.4',
  prisma: '7',
  '@prisma/client': '7',
  '@prisma/adapter-pg': '7',
  '@prisma/adapter-mariadb': '7',
  '@prisma/adapter-libsql': '7',
  '@prisma/adapter-mssql': '7',
  mongodb: '7',
  express: '5',
  fastify: '5',
  hono: '5',
}

function databasePlan(database: Database, orm: Orm): PackagePlan {
  if (database === 'memory') return { packages: ['@authward/memory'], devPackages: [] }
  if (database === 'mongodb') return { packages: ['@authward/mongodb', 'mongodb'], devPackages: [] }
  const types = DRIVER_TYPES[database]
  const driverTypes = types === undefined ? [] : [types]
  if (orm === 'prisma') {
    const driver = PRISMA[database]?.package
    return {
      packages: ['@authward/prisma', '@prisma/client', ...(driver ? [driver] : [])],
      devPackages: ['prisma'],
    }
  }
  if (orm === 'kysely') {
    const driver = database === 'turso' ? ['@libsql/kysely-libsql'] : DRIVERS[database]
    const adapter = database === 'd1' ? '@authward/workers' : '@authward/kysely'
    return {
      // The D1 adapter is built on the Kysely one, and lists it as a peer.
      packages: [...new Set([adapter, '@authward/kysely', 'kysely', ...driver])],
      devPackages: driverTypes,
    }
  }
  return {
    packages: ['@authward/drizzle', 'drizzle-orm', ...DRIVERS[database]],
    devPackages: ['drizzle-kit', ...driverTypes],
  }
}

function emailPlan(answers: Answers): PackagePlan {
  if (answers.email === 'none' || answers.email === 'console')
    return { packages: [], devPackages: [] }
  const smtp = answers.email === 'smtp'
  return {
    packages: ['@authward/email-templates', ...(smtp ? ['nodemailer'] : [])],
    devPackages: smtp ? ['@types/nodemailer'] : [],
  }
}

/**
 * Works out what to install. Packages the project already has are left out, so `init`
 * never changes a version you picked.
 */
export function planPackages(
  answers: Answers,
  installed: Pick<ReadonlySet<string>, 'has'>,
): PackagePlan {
  const db = databasePlan(answers.database, answers.orm)
  const email = emailPlan(answers)
  const client = answers.framework === 'next' ? ['@authward/client'] : []
  const packages = [
    '@authward/core',
    ...FRAMEWORK_PACKAGES[answers.framework],
    ...db.packages,
    ...email.packages,
    ...(answers.features.includes('passkey') ? ['@authward/passkey'] : []),
    ...(answers.plugins ? ['@authward/plugins'] : []),
    ...UI_PACKAGES[answers.ui],
    ...client,
  ]
  const devPackages = ['@authward/cli', ...db.devPackages, ...email.devPackages]
  const fresh = (list: readonly string[]): string[] =>
    [...new Set(list)].filter((name) => !installed.has(name))
  return { packages: fresh(packages), devPackages: fresh(devPackages) }
}

/** The Authward packages a set of answers uses, for the AI agent skills. */
export function authwardPackages(answers: Answers): string[] {
  const { packages, devPackages } = planPackages(answers, new Set())
  return [...packages, ...devPackages].filter((name) => name.startsWith('@authward/'))
}

/** Adds the version to install to each name. Authward packages all get the same one. */
export function withVersions(names: readonly string[], authward: string): string[] {
  return names.map((name) => {
    const version = name.startsWith('@authward/') ? authward : TESTED[name]
    return version === undefined ? name : `${name}@${version}`
  })
}

/** The arguments for the package manager's add command. */
export function installArgs(manager: string, names: readonly string[], dev: boolean): string[] {
  const verb = manager === 'npm' ? 'install' : 'add'
  return dev ? [verb, '-D', ...names] : [verb, ...names]
}
