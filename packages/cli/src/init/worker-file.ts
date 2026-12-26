import { DOCS, ORIGIN_CHECK } from './auth-file'
import { emailCode, emailKeys } from './email-code'
import { socialKeys } from './methods'
import {
  passwordCode,
  pluginCode,
  protectionCode,
  sections,
  socialCode,
  sortImports,
} from './option-code'
import type { Answers } from './options'

/** How a Worker reaches its database, built from `env` inside each request. */
interface WorkerDatabase {
  readonly imports: readonly string[]
  readonly adapter: string
  /** Bindings this database adds to `AuthEnv`. */
  readonly bindings: readonly string[]
}

const DRIZZLE = "import { drizzleAdapter } from '@authward/drizzle'"

function d1(orm: string): WorkerDatabase {
  const factory = orm === 'kysely' ? 'd1Adapter' : 'drizzle'
  const bindings = [
    '  /** Your D1 database, bound as DB in wrangler.jsonc. */',
    `  readonly DB: Parameters<typeof ${factory}>[0]`,
  ]
  if (orm === 'kysely')
    return {
      imports: ["import { d1Adapter } from '@authward/workers'"],
      adapter: 'd1Adapter(env.DB)',
      bindings,
    }
  return {
    imports: [DRIZZLE, "import { drizzle } from 'drizzle-orm/d1'"],
    // D1 runs each statement on its own, so the adapter doesn't open transactions.
    adapter: "drizzleAdapter(drizzle(env.DB), { provider: 'sqlite', transactions: false })",
    bindings,
  }
}

function postgres(orm: string): WorkerDatabase {
  const bindings = [
    '  /** Your PostgreSQL connection string, such as `env.HYPERDRIVE.connectionString`. */',
    '  readonly DATABASE_URL: string',
  ]
  if (orm === 'kysely')
    return {
      imports: [
        "import { kyselyAdapter } from '@authward/kysely'",
        "import { Kysely, PostgresDialect } from 'kysely'",
        "import { Pool } from 'pg'",
      ],
      adapter:
        "kyselyAdapter(new Kysely<Record<string, never>>({ dialect: new PostgresDialect({ pool }) }), { type: 'postgres' })",
      bindings,
    }
  return {
    imports: [
      DRIZZLE,
      "import { drizzle } from 'drizzle-orm/node-postgres'",
      "import { Pool } from 'pg'",
    ],
    adapter: "drizzleAdapter(drizzle(pool), { provider: 'pg' })",
    bindings,
  }
}

function workerDatabase(answers: Answers): WorkerDatabase {
  if (answers.database === 'd1') return d1(answers.orm)
  if (answers.database === 'postgres') return postgres(answers.orm)
  if (answers.database === 'turso')
    return {
      // The HTTP driver keeps no connection open, so requests can share one client.
      imports: [DRIZZLE, "import { drizzle } from 'drizzle-orm/libsql/http'"],
      adapter:
        "drizzleAdapter(drizzle({ connection: { url: env.DATABASE_URL, authToken: env.DATABASE_AUTH_TOKEN } }), { provider: 'sqlite' })",
      bindings: [
        '  /** Your Turso database URL, such as libsql://my-app.turso.io. */',
        '  readonly DATABASE_URL: string',
        '  readonly DATABASE_AUTH_TOKEN: string',
      ],
    }
  return {
    imports: ["import { memoryAdapter } from '@authward/memory'"],
    adapter: 'memoryAdapter()',
    bindings: [],
  }
}

function workerEnv(answers: Answers, database: WorkerDatabase): string[] {
  const live = answers.mode === 'production'
  return [
    '/** The bindings and secrets the Worker reads. */',
    'export interface AuthEnv {',
    '  /** Add it with `npx wrangler secret put AUTH_SECRET`, and to .dev.vars for local runs. */',
    '  readonly AUTH_SECRET: string',
    '  /** The public URL of your app. Without it, only localhost works for emailed links. */',
    `  readonly AUTH_URL${live ? '' : '?'}: string`,
    ...socialKeys(answers).map((name) => `  readonly ${name}${live ? '' : '?'}: string`),
    ...emailKeys(answers).map((name) => `  readonly ${name}: string`),
    ...database.bindings,
    '}',
  ]
}

function publicOrigin(answers: Answers): string[] {
  if (answers.mode !== 'production') return []
  return [
    '/** Your public origin. Only https, except for local runs. */',
    'function publicOrigin(value: string): string {',
    ...ORIGIN_CHECK,
    "  if (extra || (url.protocol !== 'https:' && !local))",
    "    throw new AuthwardError('INVALID_OPTIONS', {",
    "      message: 'Set AUTH_URL to your public https origin, such as https://app.example.com.',",
    '    })',
    '  return url.origin',
    '}',
  ]
}

/** A Worker can't share a PostgreSQL connection between requests, so each request opens its own. */
const PER_REQUEST = [
  '/** The part of the Worker context `withAuth` uses. `c.executionCtx` in Hono. */',
  'export interface RequestContext {',
  '  waitUntil(work: Promise<unknown>): void',
  '}',
  '',
  '/**',
  ' * Runs `use` with an Authward instance for this request, then closes its connections once',
  ' * the response is on its way. A Worker must not share a connection between requests.',
  ' * @example',
  ' * withAuth(c.env, c.executionCtx, (auth) => auth.handler(c.req.raw))',
  ' */',
  'export async function withAuth<T>(',
  '  env: AuthEnv,',
  '  context: RequestContext,',
  '  use: (auth: Auth) => Promise<T>,',
  '): Promise<T> {',
  '  const pool = new Pool({ connectionString: env.DATABASE_URL, max: 5 })',
  '  const background: Promise<unknown>[] = []',
  '  try {',
  '    return await use(build(env, pool, (work) => background.push(work)))',
  '  } finally {',
  '    context.waitUntil(Promise.allSettled(background).then(() => pool.end()))',
  '  }',
  '}',
]

const PER_ENV = [
  'const cache = new WeakMap<AuthEnv, Auth>()',
  '',
  '/** Returns the Authward instance for this Worker. Use it as `getAuth(c.env)` in Hono. */',
  'export function getAuth(env: AuthEnv): Auth {',
  '  const auth = cache.get(env) ?? build(env)',
  '  cache.set(env, auth)',
  '  return auth',
  '}',
]

/**
 * The auth file for a Cloudflare Worker. Bindings exist only inside a request, so it exports
 * `getAuth(env)`, or `withAuth(env, context, use)` for PostgreSQL, and `authOptions` for
 * `npx @authward/cli generate` to read.
 */
export function workerAuthFile(answers: Answers): string {
  const read = (name: string): string => `env.${name}`
  const database = workerDatabase(answers)
  const email = emailCode(answers, read, true)
  const social = socialCode(answers, read)
  const plugins = pluginCode(answers)
  const live = answers.mode === 'production'
  const pooled = answers.database === 'postgres'
  // The console sender needs no settings. A real one reads its key from `env`, while keeping
  // `emailAndPassword: { enabled: true }` in `authOptions` so `doctor` still inspects it.
  const hasPassword = answers.methods.includes('password')
  const dynamicEmail = email.imports.length > 0
  const early = dynamicEmail
    ? hasPassword
      ? ['  emailAndPassword: { enabled: true },']
      : []
    : passwordCode(answers, email)
  const late = dynamicEmail
    ? [
        ...(hasPassword && email.reset
          ? [
              '  emailAndPassword: {',
              '    ...authOptions.emailAndPassword,',
              `    sendResetPassword: ${email.reset},`,
              '  },',
            ]
          : []),
        ...(hasPassword && email.verify
          ? [`  emailVerification: { sendVerificationEmail: ${email.verify} },`]
          : []),
      ]
    : []
  const guard = protectionCode(answers)
  return sections(
    sortImports([
      `import { ${live ? 'AuthwardError, ' : ''}type AuthOptions, createAuth } from '@authward/core'`,
      ...plugins.imports,
      ...social.imports,
      ...email.imports,
      ...database.imports,
    ]),
    workerEnv(answers, database),
    publicOrigin(answers),
    email.setup,
    [
      '/**',
      ' * The options every request shares. `npx @authward/cli generate` reads your tables from',
      ' * them, without a database.',
      ` * Docs: ${DOCS}`,
      ' */',
      'export const authOptions = {',
      ...early,
      ...plugins.options,
      ...guard,
      '} as const satisfies Partial<AuthOptions>',
    ],
    [
      `function build(env: AuthEnv${pooled ? ', pool: Pool, waitUntil: (work: Promise<unknown>) => void' : ''}) {`,
      '  return createAuth({',
      '    ...authOptions,',
      ...(pooled ? ['    advanced: { ...authOptions.advanced, waitUntil },'] : []),
      `    baseURL: ${live ? 'publicOrigin(env.AUTH_URL)' : 'env.AUTH_URL'},`,
      '    secret: env.AUTH_SECRET,',
      ...[...late, ...social.options].map((line) => `  ${line}`),
      `    database: ${database.adapter},`,
      '  })',
      '}',
    ],
    [
      '/** Your Authward instance, for typing the client. */',
      'export type Auth = ReturnType<typeof build>',
    ],
    pooled ? PER_REQUEST : PER_ENV,
  )
}
