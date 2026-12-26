import type { Project } from './detect'
import { AUTH_SCHEMA } from './drizzle-project'
import { emailKeys } from './email-code'
import { envFileFor } from './env-file'
import { socialKeys } from './methods'
import { mountSteps, startStep } from './mount'
import type { Answers } from './options'
import { PRISMA } from './prisma'

/** What `init` did with the secret, so the next steps say only what is left. */
export type SecretResult =
  | { readonly kind: 'written'; readonly file: string }
  | { readonly kind: 'present'; readonly file: string }
  | { readonly kind: 'skipped'; readonly file: string }

function secretStep(answers: Answers, secret: SecretResult): string {
  if (answers.framework === 'cloudflare') {
    const local =
      secret.kind === 'skipped'
        ? 'Run `npx @authward/cli secret` and put AUTH_SECRET in .dev.vars, kept out of git.'
        : `AUTH_SECRET is in ${secret.file} for local runs.`
    return `${local} For production: \`npx wrangler secret put AUTH_SECRET\`.`
  }
  if (secret.kind === 'written')
    return `AUTH_SECRET is in ${secret.file}. Keep that file out of git.`
  if (secret.kind === 'present') return `AUTH_SECRET was already in ${secret.file}, so it was kept.`
  return `Run \`npx @authward/cli secret\` and put AUTH_SECRET in ${secret.file}. Add ${secret.file} to .gitignore first.`
}

function databaseUrlStep(answers: Answers, file: string): string | undefined {
  if (answers.database === 'memory' || answers.database === 'd1') return undefined
  if (answers.framework === 'cloudflare')
    return `Set DATABASE_URL in ${file} for local runs, and with \`npx wrangler secret put DATABASE_URL\` for production.`
  if (answers.database === 'sqlite')
    return `DATABASE_URL is the SQLite file. Default: ${answers.orm === 'prisma' ? 'file:./prisma/dev.db' : 'sqlite.db'}.`
  if (answers.database === 'turso')
    return `Set DATABASE_URL and DATABASE_AUTH_TOKEN in ${file}, from \`turso db show\` and \`turso db tokens create\`. Use file:local.db and no token for a local file.`
  return `Set DATABASE_URL to your database connection string in ${file}, next to AUTH_SECRET.`
}

function settingSteps(answers: Answers, secret: SecretResult): string[] {
  const { file } = secret
  const database = databaseUrlStep(answers, file)
  const keys = [...socialKeys(answers), ...emailKeys(answers)]
  const live =
    answers.mode === 'production'
      ? [
          `On the live server, set AUTH_URL to your public https origin${keys.length > 0 ? ', with the settings below' : ''}. It refuses to start without them.`,
        ]
      : ['Before you deploy, set AUTH_URL to the public https address of your app.']
  return [
    secretStep(answers, secret),
    ...(database ? [database] : []),
    ...(answers.framework === 'cloudflare' && answers.mode === 'production'
      ? [`For local runs, add AUTH_URL=http://localhost:8787 to ${file}.`]
      : []),
    ...live,
    ...(keys.length > 0 ? [`Set ${keys.join(', ')} in ${file} too.`] : []),
  ]
}

function drizzleSteps(answers: Answers, project: Project): string[] {
  const schema = project.drizzle?.authSchema ?? AUTH_SCHEMA
  const provider = { postgres: 'pg', mysql: 'mysql' }[answers.database as string] ?? 'sqlite'
  const worker =
    answers.framework === 'cloudflare' ? ` --adapter drizzle --provider ${provider}` : ''
  const output = schema === AUTH_SCHEMA ? '' : ` --output ${schema}`
  return [
    'Create the tables:',
    `  npx @authward/cli generate${worker}${output}`,
    ...(project.drizzle
      ? [
          `  Add './${schema}' to \`schema\` in your ${project.drizzle.config}. Without it Drizzle makes no auth tables.`,
        ]
      : []),
    '  npx drizzle-kit generate',
    ...(answers.database === 'd1' ? d1Apply('drizzle') : ['  npx drizzle-kit migrate']),
  ]
}

function d1Apply(folder: string): string[] {
  return [
    '  npx wrangler d1 migrations apply <your-database> --local',
    `Set "migrations_dir": "${folder}" on the database in wrangler.jsonc first.`,
  ]
}

function prismaSteps(answers: Answers, project: Project): string[] {
  const provider = PRISMA[answers.database]?.provider ?? 'postgresql'
  // One folder holds every model once prisma.config.ts points at it.
  const manual = project.prisma.config || project.prisma.major < 7
  return [
    'Create the tables:',
    `  npx @authward/cli generate --provider ${provider} --output prisma/auth.prisma`,
    ...(manual
      ? [
          "  Set `schema: 'prisma'` in your Prisma config, so Prisma reads both files in that folder.",
        ]
      : []),
    ...(answers.database === 'sqlserver' && project.prisma.schema
      ? ['  Add previewFeatures = ["partialIndexes"] to the generator block of schema.prisma.']
      : []),
    '  npx prisma migrate dev --name auth',
    '  npx prisma generate',
  ]
}

function kyselySteps(answers: Answers): string[] {
  if (answers.framework !== 'cloudflare') return ['Create the tables: npx @authward/cli migrate']
  if (answers.database === 'd1')
    return [
      'Create the tables:',
      '  npx @authward/cli generate --adapter sql --provider sqlite --output migrations/0001_auth.sql',
      ...d1Apply('migrations'),
    ]
  return [
    'Create the tables, then run the SQL file against your database:',
    '  npx @authward/cli generate --adapter sql --provider postgres',
  ]
}

/** MySQL compares text without case by default, but ids and tokens differ by case. */
function collationSteps(answers: Answers): string[] {
  if (answers.database !== 'mysql' || answers.orm === 'kysely') return []
  return [
    'Create the MySQL database with a case-sensitive collation, because ids and tokens differ by case:',
    '  CREATE DATABASE app CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;',
  ]
}

function tableSteps(answers: Answers, project: Project): string[] {
  if (answers.database === 'memory') return []
  if (answers.database === 'mongodb')
    return ['MongoDB needs no migration. Authward adds its indexes on first use.']
  if (answers.orm === 'prisma') return prismaSteps(answers, project)
  if (answers.orm === 'kysely') return kyselySteps(answers)
  return drizzleSteps(answers, project)
}

function uiStep(answers: Answers): string | undefined {
  if (answers.ui === 'none') return undefined
  if (answers.ui === 'react')
    return 'Copy the screens you want: npx @authward/cli ui add sign-in sign-up (or import them from @authward/react-ui).'
  if (answers.ui === 'native')
    return 'Import screens from @authward/native-ui with `native={authClient.expo}`, swap `memoryTokens()` for `secureStoreTokens(SecureStore)` from `expo-secure-store`, and add `expo()` from `@authward/expo/server` with `session: { bearer: true }` on your server.'
  return `Import the screens from @authward/${answers.ui}-ui. They take the client from auth-client.ts.`
}

function emailStep(answers: Answers): string | undefined {
  if (!answers.methods.includes('password')) return undefined
  if (answers.email === 'none')
    return 'Email is off, so nobody can reset a password. Add `sendResetPassword` before you launch.'
  if (answers.email !== 'console') return undefined
  return answers.mode === 'quick'
    ? 'Password reset links appear in the terminal.'
    : 'Verification and password reset links appear in the terminal. New accounts sign in after opening theirs. Set up a real sender before you launch.'
}

function hostStep(answers: Answers): string | undefined {
  if (answers.framework === 'cloudflare' || answers.host !== 'unknown') return undefined
  return "Rate limits need the visitor's IP. Once you know your host, set `advanced.ipAddressHeaders` to the header it puts the IP in."
}

const DURABLE_OBJECT = [
  'Optional: AuthwardStore from @authward/workers keeps rate limits and sessions in a Durable Object instead. Export it from your Worker and add this to wrangler.jsonc:',
  '  "durable_objects": { "bindings": [{ "name": "AUTH_STORE", "class_name": "AuthwardStore" }] }',
  '  "migrations": [{ "tag": "v1", "new_sqlite_classes": ["AuthwardStore"] }]',
]

function workerStep(answers: Answers): string | undefined {
  if (answers.database === 'postgres')
    return 'Add "compatibility_flags": ["nodejs_compat"] to wrangler.jsonc. The PostgreSQL driver needs it.'
  if (answers.database !== 'd1') return undefined
  return 'Bind the database as DB in wrangler.jsonc: "d1_databases": [{ "binding": "DB", "database_name": "...", "database_id": "..." }].'
}

/** The steps left after `init`, in the order to do them. */
export function nextSteps(answers: Answers, project: Project, secret: SecretResult): string[] {
  const mount = mountSteps(answers, project)
  const onWorker = answers.framework === 'cloudflare'
  const worker = onWorker ? workerStep(answers) : undefined
  const last = [emailStep(answers), startStep(answers), uiStep(answers), hostStep(answers)]
  return [
    ...settingSteps(answers, secret),
    ...(worker ? [worker] : []),
    ...collationSteps(answers),
    ...tableSteps(answers, project),
    ...(mount.length > 0
      ? ['Serve the auth routes in your server:', ...mount.map((line) => `  ${line}`)]
      : []),
    ...last.filter((step) => step !== undefined),
    ...(onWorker ? DURABLE_OBJECT : []),
  ]
}

/** The steps for a preview, where no secret exists yet. */
export function previewSteps(answers: Answers, project: Project): string[] {
  return nextSteps(answers, project, { kind: 'skipped', file: envFileFor(answers.framework) })
}
