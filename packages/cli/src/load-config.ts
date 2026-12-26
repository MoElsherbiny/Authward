import { existsSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import type { Adapter, Auth, AuthOptions, TableDefinition } from '@authward/core'
import { createAuth, idKindOf, toTables } from '@authward/core'
import { createJiti } from 'jiti'
import { createSecret } from './commands/secret'
import { frameworkModules, PRISMA_STUB } from './framework-modules'
import { CliError } from './io'
import { explainLoadError, missingModule, needsPrismaClient } from './load-error'

const SEARCH = [
  'auth.ts',
  'src/auth.ts',
  'lib/auth.ts',
  'src/lib/auth.ts',
  'server/auth.ts',
  'src/server/auth.ts',
  'utils/auth.ts',
]

/** What the CLI needs from your auth file. */
export interface LoadedAuth {
  readonly path: string
  /** The running instance, or `undefined` when the file exports only `authOptions`. */
  readonly auth: Auth | undefined
  readonly tables: readonly TableDefinition[]
  readonly ids: 'string' | 'serial'
  readonly adapter: Adapter & Record<string, unknown>
  /** The options as written in the file, before defaults. `doctor` checks these. */
  readonly options: Partial<AuthOptions> & Readonly<Record<string, unknown>>
}

function findConfig(cwd: string, given: string | undefined): string {
  if (given) {
    const path = resolve(cwd, given)
    if (!existsSync(path)) throw new CliError(`No auth file at ${given}.`)
    return path
  }
  const found = SEARCH.map((candidate) => resolve(cwd, candidate)).find((path) => existsSync(path))
  if (!found)
    throw new CliError(
      `No auth file found. Looked for ${SEARCH.join(', ')}. Pass --config <path> to name it.`,
    )
  return found
}

/** The nearest tsconfig.json or jsconfig.json, whose `paths` the auth file may use. */
function pathsConfig(from: string): string | undefined {
  let dir = dirname(from)
  for (;;) {
    const found = ['tsconfig.json', 'jsconfig.json']
      .map((name) => join(dir, name))
      .find((path) => existsSync(path))
    if (found) return found
    const parent = dirname(dir)
    if (parent === dir) return undefined
    dir = parent
  }
}

type AuthModule = Record<string, unknown>

async function importWith(cwd: string, path: string, extra: AuthModule): Promise<AuthModule> {
  const lib = join(cwd, 'src/lib')
  const config = pathsConfig(path)
  const jiti = createJiti(path, {
    interopDefault: true,
    moduleCache: false,
    virtualModules: { ...frameworkModules(), ...extra },
    // SvelteKit's own alias, which its tsconfig only has after the first `svelte-kit sync`.
    ...(existsSync(lib) ? { alias: { $lib: lib } } : {}),
    ...(config ? { tsconfigPaths: config } : {}),
  })
  return (await jiti.import(path)) as AuthModule
}

/**
 * The generated Prisma client needs the models, and the CLI reads this file to write them.
 * So a client that isn't there yet is replaced by an empty one, just to read the schema.
 */
function prismaStub(error: unknown): AuthModule | undefined {
  if (needsPrismaClient(error)) return { '@prisma/client': PRISMA_STUB }
  const missing = missingModule(error)
  return missing && /prisma/i.test(missing) && !/adapter/.test(missing)
    ? { [missing]: PRISMA_STUB }
    : undefined
}

const CLI_FLAG = Symbol.for('authward.cli')

async function importAuth(cwd: string, path: string, verbose: boolean): Promise<AuthModule> {
  // Tells the adapters to load with an outdated schema: `generate` is what brings it up to date.
  const store = globalThis as Record<symbol, unknown>
  const previous = store[CLI_FLAG]
  store[CLI_FLAG] = true
  try {
    return await importWith(cwd, path, {}).catch((error: unknown) => {
      const stub = prismaStub(error)
      if (!stub) throw error
      return importWith(cwd, path, stub)
    })
  } catch (error) {
    throw new CliError(explainLoadError(path, error, verbose))
  } finally {
    if (previous === undefined) delete store[CLI_FLAG]
    else store[CLI_FLAG] = previous
  }
}

/**
 * Reads .env.local, .env and a Worker's .dev.vars into the environment, as most frameworks do
 * in development, so an auth file that reads DATABASE_URL loads. A variable already set wins.
 */
function loadEnvFiles(cwd: string): void {
  for (const name of ['.env.local', '.env', '.dev.vars']) {
    const path = resolve(cwd, name)
    if (!existsSync(path) || !statSync(path).isFile()) continue
    try {
      process.loadEnvFile(path)
    } catch {
      throw new CliError(`Could not read ${name}. Check its format and permissions.`)
    }
  }
}

function isAuth(value: unknown): value is Auth {
  return typeof value === 'object' && value !== null && 'schema' in value && 'options' in value
}

/** The adapter id `loadAuth` reports for a file that exports only `authOptions`. */
export const NO_ADAPTER = 'unset'

/**
 * Stands in for the database when a file exports only `authOptions`, as a Cloudflare
 * Worker's does: its database exists only inside a request. It reads the schema and
 * refuses every query.
 */
function schemaOnlyAdapter(): Adapter {
  const refuse = (): never => {
    throw new CliError('The CLI only reads your schema. It never queries the database.')
  }
  return {
    id: NO_ADAPTER,
    create: refuse,
    findOne: refuse,
    findMany: refuse,
    update: refuse,
    updateMany: refuse,
    delete: refuse,
    deleteMany: refuse,
    count: refuse,
  }
}

function fromOptions(value: unknown): Auth | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  // A fresh random secret, kept in memory: this instance only describes the tables.
  return createAuth({
    ...(value as AuthOptions),
    secret: createSecret(),
    database: schemaOnlyAdapter(),
  })
}

/**
 * Loads your auth file (TypeScript or JavaScript, no build step) and reads the
 * tables your setup needs: core tables, plugin tables and your custom fields.
 * The file must export the result of `createAuth`, as `auth` or as the default export.
 * A file whose database exists only per request, such as a Worker's, can export the
 * options it passes to `createAuth` as `authOptions` instead.
 */
export async function loadAuth(
  cwd: string,
  given: string | undefined,
  verbose = false,
): Promise<LoadedAuth> {
  const path = findConfig(cwd, given)
  loadEnvFiles(cwd)
  const module = await importAuth(cwd, path, verbose)
  const running = [module.auth, module.default].find(isAuth)
  const auth = running ?? fromOptions(module.authOptions)
  if (!auth)
    throw new CliError(
      `${path} must export your Authward instance as \`auth\` or as the default export, or its options as \`authOptions\`.`,
    )
  const database = auth.options.database
  const written = running ? running.options : module.authOptions
  return {
    path,
    auth: running,
    tables: toTables(auth.schema),
    ids: idKindOf(auth.options.advanced?.generateId),
    adapter: (typeof database === 'function' ? database() : database) as Adapter &
      Record<string, unknown>,
    options: written as Partial<AuthOptions> & Readonly<Record<string, unknown>>,
  }
}

/** Closes any connection pool held by the loaded adapter so the CLI process exits cleanly. */
export async function closeAdapter(loaded: LoadedAuth): Promise<void> {
  const closeable = loaded.adapter as {
    close?: () => Promise<void>
    kysely?: { destroy?: () => Promise<void> }
  }
  if (typeof closeable.close === 'function') await closeable.close()
  else await closeable.kysely?.destroy?.()
}
