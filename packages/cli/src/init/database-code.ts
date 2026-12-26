import { type EnvCode, reloads } from './env-code'
import type { Database, Framework, Orm } from './options'
import { PRISMA, type PrismaSetup } from './prisma'

/** The lines an auth file needs to reach its database. */
export interface DatabaseCode {
  readonly imports: readonly string[]
  /** Statements that run before `createAuth`, such as opening a connection. */
  readonly setup: readonly string[]
  /** The expression passed to `createAuth` as `database`. */
  readonly adapter: string
}

/** What decides the database code of a Node.js, Bun or Deno server. */
export interface DatabaseChoice {
  readonly framework: Framework
  readonly database: Database
  readonly orm: Orm
  readonly env: EnvCode
  /** Where the Prisma client is, relative to the auth file. */
  readonly prisma: PrismaSetup
}

/** One connection: the statements before it, its imports and the expression that opens it. */
interface Connection {
  readonly imports: readonly string[]
  readonly before: readonly string[]
  readonly open: string
}

const NEEDS_ERROR = "import { AuthwardError } from '@authward/core'"

function readUrl(env: EnvCode, hint: string): string[] {
  return [
    `const url = ${env.read('DATABASE_URL')}`,
    'if (!url)',
    `  throw new AuthwardError('INVALID_OPTIONS', { message: 'Set DATABASE_URL to ${hint}.' })`,
  ]
}

function serverUrl(env: EnvCode): string[] {
  return readUrl(env, 'your database connection string')
}

function tursoUrl(env: EnvCode): string[] {
  return [
    ...readUrl(env, 'your Turso database URL, or to file:local.db for a local file'),
    '// A local file needs no token.',
    `const authToken = ${env.read('DATABASE_AUTH_TOKEN')}`,
  ]
}

function sqliteFile(env: EnvCode): string {
  return `${env.read('DATABASE_URL')} ?? 'sqlite.db'`
}

const TOKEN = '...(authToken ? { authToken } : {})'

function drizzleConnection(database: Database, env: EnvCode): Connection {
  const from = (driver: string): string[] => [`import { drizzle } from 'drizzle-orm/${driver}'`]
  if (database === 'mysql')
    return { imports: from('mysql2'), before: serverUrl(env), open: 'drizzle(url)' }
  if (database === 'sqlite')
    return { imports: from('better-sqlite3'), before: [], open: `drizzle(${sqliteFile(env)})` }
  if (database === 'turso')
    return {
      imports: from('libsql'),
      before: tursoUrl(env),
      open: `drizzle({ connection: { url, ${TOKEN} } })`,
    }
  return { imports: from('node-postgres'), before: serverUrl(env), open: 'drizzle(url)' }
}

function kyselyConnection(database: Database, env: EnvCode): Connection {
  const open = (dialect: string): string =>
    `new Kysely<Record<string, never>>({ dialect: ${dialect} })`
  if (database === 'mysql')
    return {
      imports: [
        "import { Kysely, MysqlDialect } from 'kysely'",
        "import { createPool } from 'mysql2'",
      ],
      before: serverUrl(env),
      // Without a time zone, mysql2 reads dates of your own queries in the server's local time.
      open: open("new MysqlDialect({ pool: createPool({ uri: url, timezone: 'Z' }) })"),
    }
  if (database === 'sqlite')
    return {
      imports: [
        "import Database from 'better-sqlite3'",
        "import { Kysely, SqliteDialect } from 'kysely'",
      ],
      before: [],
      open: open(`new SqliteDialect({ database: new Database(${sqliteFile(env)}) })`),
    }
  if (database === 'turso')
    return {
      imports: [
        "import { LibsqlDialect } from '@libsql/kysely-libsql'",
        "import { Kysely } from 'kysely'",
      ],
      before: tursoUrl(env),
      open: open(`new LibsqlDialect({ url, ${TOKEN} })`),
    }
  return {
    // pg is a CommonJS package, so Node.js only finds Pool on its default export.
    imports: ["import { Kysely, PostgresDialect } from 'kysely'", "import pg from 'pg'"],
    before: serverUrl(env),
    open: open('new PostgresDialect({ pool: new pg.Pool({ connectionString: url }) })'),
  }
}

function prismaConnection(database: Database, env: EnvCode, prisma: PrismaSetup): Connection {
  const client = `import { PrismaClient } from '${prisma.client}'`
  const driver = PRISMA[database]
  // Prisma 6 and older bring their own engine and read DATABASE_URL from the schema.
  if (!prisma.driverAdapter || !driver)
    return { imports: [client], before: [], open: 'new PrismaClient()' }
  const local = database === 'sqlite'
  return {
    imports: [client, `import { ${driver.adapter} } from '${driver.package}'`],
    before: local ? [] : serverUrl(env),
    open: `new PrismaClient({ adapter: new ${driver.adapter}(${driver.config(
      local ? `${env.read('DATABASE_URL')} ?? '${prisma.localFile}'` : 'url',
    )}) })`,
  }
}

const SHARED_WHY = {
  memory: [
    '// Everything is lost when the server stops. Use a real database before you launch.',
    '// Routes and pages can load this file separately, so they share one store.',
  ],
  connection: [
    '// The dev server loads this file again after each edit. One shared connection keeps old',
    '// ones from piling up.',
  ],
} as const

/** Opens `name` once per process when the framework reloads the file, or directly otherwise. */
function assign(framework: Framework, name: string, open: string, memory = false): string[] {
  if (!reloads(framework))
    return [...(memory ? [SHARED_WHY.memory[0]] : []), `const ${name} = ${open}`]
  const key = `auth${name[0]?.toUpperCase()}${name.slice(1)}`
  return [
    ...(memory ? SHARED_WHY.memory : SHARED_WHY.connection),
    `const open = () => ${open}`,
    `const shared = globalThis as typeof globalThis & { ${key}?: ReturnType<typeof open> }`,
    `shared.${key} ??= open()`,
    `const ${name} = shared.${key}`,
  ]
}

function connected(
  choice: DatabaseChoice,
  connection: Connection,
  name: string,
  adapter: { from: string; code: string },
): DatabaseCode {
  return {
    imports: [
      ...(connection.before.length > 0 ? [NEEDS_ERROR] : []),
      `import { ${adapter.code.slice(0, adapter.code.indexOf('('))} } from '${adapter.from}'`,
      ...connection.imports,
    ],
    setup: [...connection.before, ...assign(choice.framework, name, connection.open)],
    adapter: adapter.code,
  }
}

const DRIZZLE_PROVIDER: Readonly<Partial<Record<Database, string>>> = {
  postgres: 'pg',
  mysql: 'mysql',
}

const KYSELY_TYPE: Readonly<Partial<Record<Database, string>>> = {
  postgres: 'postgres',
  mysql: 'mysql',
}

/** The database code for a Node.js, Bun or Deno server, where the connection is made once. */
export function serverDatabaseCode(choice: DatabaseChoice): DatabaseCode {
  const { framework, database, orm, env } = choice
  if (database === 'memory')
    return {
      imports: ["import { memoryAdapter } from '@authward/memory'"],
      setup: assign(framework, 'store', 'memoryAdapter()', true),
      adapter: 'store',
    }
  if (database === 'mongodb') {
    const mongo = {
      imports: ["import { MongoClient } from 'mongodb'"],
      before: serverUrl(env),
      open: 'new MongoClient(url)',
    }
    const code = 'mongodbAdapter(client.db(), { client })'
    return connected(choice, mongo, 'client', { from: '@authward/mongodb', code })
  }
  if (orm === 'prisma')
    return connected(choice, prismaConnection(database, env, choice.prisma), 'prisma', {
      from: '@authward/prisma',
      code: 'prismaAdapter(prisma)',
    })
  if (orm === 'kysely')
    return connected(choice, kyselyConnection(database, env), 'db', {
      from: '@authward/kysely',
      code: `kyselyAdapter(db, { type: '${KYSELY_TYPE[database] ?? 'sqlite'}' })`,
    })
  return connected(choice, drizzleConnection(database, env), 'db', {
    from: '@authward/drizzle',
    code: `drizzleAdapter(db, { provider: '${DRIZZLE_PROVIDER[database] ?? 'sqlite'}' })`,
  })
}
