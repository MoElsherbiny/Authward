import { serverAuthFile } from './auth-file'
import type { Project } from './detect'
import { AUTH_SCHEMA } from './drizzle-project'
import { envFileFor } from './env-file'
import { suffixFor, usesSrc } from './layout'
import type { Answers, Database, Ui } from './options'
import { prismaConfigFile, prismaSchemaFile, prismaSetup } from './prisma'
import { frameworkRoute } from './routes'
import { workerAuthFile } from './worker-file'

/** One file `init` writes, by its path from the project root. */
export interface InitFile {
  readonly path: string
  readonly text: string
}

/** Where the auth file goes, so `npx @authward/cli generate` finds it without --config. */
export function authPath(answers: Answers, src: boolean): string {
  const base = src ? 'src/' : ''
  return answers.framework === 'next' ? `${base}lib/auth.ts` : `${base}auth.ts`
}

const CLIENT_ENTRY: Readonly<Record<Ui, string>> = {
  none: '@authward/client',
  react: '@authward/client/react',
  native: '@authward/expo/react',
  vue: '@authward/client/vue',
  solid: '@authward/client/solid',
  svelte: '@authward/client/svelte',
  angular: '@authward/client',
}

function clientFile(answers: Answers, suffix: string): string {
  const worker = answers.framework === 'cloudflare'
  const authType = worker ? 'Auth' : 'typeof auth'
  const typeImport = `import type { ${worker ? 'Auth' : 'auth'} } from './auth${suffix}'`
  if (answers.ui === 'native') {
    return [
      "import { memoryTokens } from '@authward/expo'",
      "import { createExpoClient } from '@authward/expo/react'",
      '// Type-only, so no server code reaches the app bundle.',
      typeImport,
      '',
      '/**',
      ' * Calls your auth server from React Native or Expo.',
      ' * Replace `memoryTokens()` with `secureStoreTokens(SecureStore)` from `@authward/expo`',
      ' * and `expo-secure-store` before shipping, and set `EXPO_PUBLIC_AUTH_URL`.',
      ' */',
      `export const authClient = createExpoClient<${authType}>({`,
      "  baseURL: process.env.EXPO_PUBLIC_AUTH_URL ?? 'http://localhost:3000',",
      '  tokens: memoryTokens(),',
      '})',
      '',
    ].join('\n')
  }
  const entry =
    CLIENT_ENTRY[answers.framework === 'next' && answers.ui === 'none' ? 'react' : answers.ui]
  return [
    `import { createAuthClient } from '${entry}'`,
    // Type-only, so no server code reaches the browser bundle.
    typeImport,
    '',
    '/** Calls your auth routes from the browser, with types from your server setup. */',
    `export const authClient = createAuthClient<${authType}>()`,
    '',
  ].join('\n')
}

function nextRoute(): string {
  return [
    "import { toNextJsHandler } from '@authward/next'",
    "import { auth } from '../../../../lib/auth'",
    '',
    '// Every Authward route lives under /api/auth.',
    'export const { GET, POST, PUT, PATCH, DELETE, OPTIONS } = toNextJsHandler(auth)',
    '',
  ].join('\n')
}

const DIALECTS: Readonly<Partial<Record<Database, string>>> = {
  postgres: 'postgresql',
  mysql: 'mysql',
  sqlite: 'sqlite',
  turso: 'turso',
  d1: 'sqlite',
}

function drizzleCredentials(database: Database): string[] {
  // Wrangler applies the migrations of a D1 database, so Drizzle Kit never connects to it.
  if (database === 'd1') return []
  if (database === 'sqlite')
    return ["  dbCredentials: { url: process.env.DATABASE_URL ?? 'sqlite.db' },"]
  if (database === 'turso')
    return [
      '  dbCredentials: {',
      "    url: process.env.DATABASE_URL ?? '',",
      '    // A local file needs no token.',
      '    ...(process.env.DATABASE_AUTH_TOKEN',
      '      ? { authToken: process.env.DATABASE_AUTH_TOKEN }',
      '      : {}),',
      '  },',
    ]
  return ["  dbCredentials: { url: process.env.DATABASE_URL ?? '' },"]
}

function drizzleConfig(answers: Answers): string {
  const env = envFileFor(answers.framework)
  const connects = answers.database !== 'd1'
  return [
    ...(connects ? ["import { existsSync } from 'node:fs'"] : []),
    "import { defineConfig } from 'drizzle-kit'",
    "import { getTableName, is, Table } from 'drizzle-orm'",
    `import * as authSchema from './${AUTH_SCHEMA.replace(/\.ts$/, '')}'`,
    '',
    ...(connects
      ? [
          `// Drizzle Kit doesn't read ${env} the way your app does.`,
          `if (existsSync('${env}')) process.loadEnvFile('${env}')`,
          '',
        ]
      : []),
    'export default defineConfig({',
    `  dialect: '${DIALECTS[answers.database] ?? 'postgresql'}',`,
    `  schema: ['./${AUTH_SCHEMA}'],`,
    '  // Drizzle Kit leaves every other table in the database alone. When you add your own schema',
    '  // files above, add their tables here too, or remove this filter.',
    '  tablesFilter: Object.values(authSchema).flatMap((item) =>',
    '    is(item, Table) ? [getTableName(item)] : [],',
    '  ),',
    "  out: './drizzle',",
    ...drizzleCredentials(answers.database),
    '})',
    '',
  ].join('\n')
}

function databaseFiles(answers: Answers, project: Project, src: boolean): InitFile[] {
  if (answers.orm === 'drizzle')
    return project.drizzle ? [] : [{ path: 'drizzle.config.ts', text: drizzleConfig(answers) }]
  if (answers.orm !== 'prisma') return []
  const { prisma, layout } = project
  const files: InitFile[] = []
  if (!prisma.schema)
    files.push({
      path: 'prisma/schema.prisma',
      text: prismaSchemaFile(answers.database, src, suffixFor(layout, answers.framework)),
    })
  if (!prisma.config && prisma.major >= 7)
    files.push({
      path: 'prisma.config.ts',
      text: prismaConfigFile(answers.database, envFileFor(answers.framework)),
    })
  return files
}

/** Every file `init` writes for a set of answers. Files that already exist are kept. */
export function initFiles(answers: Answers, project: Project): InitFile[] {
  const { framework } = answers
  const src = usesSrc(project.layout, framework)
  const suffix = suffixFor(project.layout, framework)
  const auth = authPath(answers, src)
  const dir = auth.slice(0, auth.lastIndexOf('/') + 1)
  const prisma = prismaSetup(project.prisma, auth, { src, suffix })
  const files: InitFile[] = [
    {
      path: auth,
      text: framework === 'cloudflare' ? workerAuthFile(answers) : serverAuthFile(answers, prisma),
    },
  ]
  const route = frameworkRoute(framework, auth)
  if (route) files.push(route)
  if (framework === 'next')
    files.push({ path: `${src ? 'src/' : ''}app/api/auth/[...all]/route.ts`, text: nextRoute() })
  if (framework === 'next' || answers.ui !== 'none')
    files.push({ path: `${dir}auth-client.ts`, text: clientFile(answers, suffix) })
  return [...files, ...databaseFiles(answers, project, src)]
}
