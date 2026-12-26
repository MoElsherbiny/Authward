import { existsSync, readFileSync } from 'node:fs'
import { join, posix } from 'node:path'
import type { Database } from './options'

/** The Prisma driver adapter for one database, and how to build it from a URL expression. */
interface PrismaDriver {
  readonly provider: string
  readonly package: string
  readonly adapter: string
  readonly config: (url: string) => string
}

/** Prisma 7 talks to the database through one of these. */
export const PRISMA: Readonly<Partial<Record<Database, PrismaDriver>>> = {
  postgres: {
    provider: 'postgresql',
    package: '@prisma/adapter-pg',
    adapter: 'PrismaPg',
    config: (url) => `{ connectionString: ${url} }`,
  },
  mysql: {
    provider: 'mysql',
    package: '@prisma/adapter-mariadb',
    adapter: 'PrismaMariaDb',
    config: (url) => url,
  },
  sqlserver: {
    provider: 'sqlserver',
    package: '@prisma/adapter-mssql',
    adapter: 'PrismaMssql',
    config: (url) => url,
  },
  // libSQL reads plain SQLite files, and its package installs without a build step.
  sqlite: {
    provider: 'sqlite',
    package: '@prisma/adapter-libsql',
    adapter: 'PrismaLibSql',
    config: (url) => `{ url: ${url} }`,
  },
}

/** What `init` found of Prisma in the project. */
export interface PrismaProject {
  /** `prisma/schema.prisma`, when it exists. */
  readonly schema: string | undefined
  /** The client folder from the `output` of an existing schema, from the project root. */
  readonly output: string | undefined
  /** True for the older `prisma-client-js` generator with no `output`. */
  readonly packageClient: boolean
  readonly provider: string | undefined
  readonly config: boolean
  /** The installed major version, or 7, the one `init` installs. */
  readonly major: number
}

/** How the generated files reach the Prisma client. */
export interface PrismaSetup {
  /** The import path of the client, from the auth file. */
  readonly client: string
  readonly driverAdapter: boolean
  /** The SQLite file used when DATABASE_URL is not set. */
  readonly localFile: string
}

const SCHEMA = 'prisma/schema.prisma'
const CONFIGS = ['prisma.config.ts', 'prisma.config.js', 'prisma.config.mts', 'prisma.config.mjs']

function block(text: string, kind: string): string {
  return new RegExp(`^\\s*${kind}\\s+\\w+\\s*\\{([^}]*)\\}`, 'm').exec(text)?.[1] ?? ''
}

function field(text: string, name: string): string | undefined {
  return new RegExp(`^\\s*${name}\\s*=\\s*"([\\w@./-]+)"`, 'm').exec(text)?.[1]
}

/** Reads the Prisma schema and version a project already has. */
export function readPrisma(cwd: string, dependencies: ReadonlyMap<string, string>): PrismaProject {
  const range = dependencies.get('prisma') ?? dependencies.get('@prisma/client') ?? ''
  const major = Number(/\d+/.exec(range)?.[0] ?? 7)
  const path = join(cwd, SCHEMA)
  const text = existsSync(path) ? readFileSync(path, 'utf8') : ''
  const generator = block(text, 'generator')
  const output = field(generator, 'output')
  return {
    schema: text === '' ? undefined : SCHEMA,
    output: output === undefined ? undefined : posix.join('prisma', output),
    packageClient: output === undefined && field(generator, 'provider') === 'prisma-client-js',
    provider: field(block(text, 'datasource'), 'provider'),
    config: CONFIGS.some((name) => existsSync(join(cwd, name))),
    major,
  }
}

/** The folder the client is generated into: the project's own, or `generated/prisma`. */
function clientDir(project: PrismaProject, src: boolean): string {
  return project.output ?? `${src ? 'src/' : ''}generated/prisma`
}

/** Works out the client import for an auth file, ending in `suffix` where Node.js needs one. */
export function prismaSetup(
  project: PrismaProject,
  auth: string,
  options: { readonly src: boolean; readonly suffix: string },
): PrismaSetup {
  const path = posix.relative(posix.dirname(auth), `${clientDir(project, options.src)}/client`)
  const relative = path.startsWith('.') ? path : `./${path}`
  return {
    client: project.packageClient ? '@prisma/client' : `${relative}${options.suffix}`,
    driverAdapter: project.major >= 7,
    localFile: 'file:./prisma/dev.db',
  }
}

/** A first `schema.prisma`. The auth models go in their own file next to it. */
export function prismaSchemaFile(database: Database, src: boolean, suffix: string): string {
  const extension = suffix === '' ? [] : [`  importFileExtension = "${suffix.slice(1)}"`]
  return [
    'generator client {',
    '  provider = "prisma-client"',
    `  output   = "../${src ? 'src/' : ''}generated/prisma"`,
    ...extension,
    // SQL Server counts two empty values as a clash, so its unique indexes skip them.
    ...(database === 'sqlserver' ? ['  previewFeatures = ["partialIndexes"]'] : []),
    '}',
    '',
    'datasource db {',
    `  provider = "${PRISMA[database]?.provider ?? 'postgresql'}"`,
    '}',
    '',
  ].join('\n')
}

/** `prisma.config.ts`, which Prisma 7 reads for the database URL and the schema folder. */
export function prismaConfigFile(database: Database, envFile: string): string {
  const url =
    database === 'sqlite'
      ? "process.env.DATABASE_URL ?? 'file:./prisma/dev.db'"
      : "process.env.DATABASE_URL ?? ''"
  return [
    "import { existsSync } from 'node:fs'",
    "import { defineConfig } from 'prisma/config'",
    '',
    "// Prisma doesn't read env files by itself.",
    `if (existsSync('${envFile}')) process.loadEnvFile('${envFile}')`,
    '',
    'export default defineConfig({',
    '  // A folder, so your models and auth.prisma can sit side by side.',
    "  schema: 'prisma',",
    "  migrations: { path: 'prisma/migrations' },",
    `  datasource: { url: ${url} },`,
    '})',
    '',
  ].join('\n')
}
