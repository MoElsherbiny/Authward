import { serverDatabaseCode } from './database-code'
import { emailCode, emailKeys } from './email-code'
import { type EnvCode, envCode } from './env-code'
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
import type { PrismaSetup } from './prisma'

/** The docs link in the comment of every generated auth file. */
export const DOCS = 'https://authward.buildwithsherbo.com/docs'

/** The start of `publicOrigin`, shared by the server and Worker files. */
export const ORIGIN_CHECK = [
  '  let url: URL',
  '  try {',
  '    url = new URL(value)',
  '  } catch {',
  "    throw new AuthwardError('INVALID_OPTIONS', { message: 'Set AUTH_URL to a full URL.' })",
  '  }',
  "  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1'",
  "  const extra = url.username || url.password || url.pathname !== '/' || url.search || url.hash",
] as const

/** Refuses to start a live server that is missing a setting. Anywhere else it stays quiet. */
function productionChecks(answers: Answers, env: EnvCode): string[] {
  if (answers.mode !== 'production') return []
  const names = ['AUTH_URL', ...socialKeys(answers), ...emailKeys(answers)]
  return [
    '// Off in development, in the Authward CLI and while building, which run without these.',
    `const live = ${env.live}`,
    'const settings = {',
    ...names.map((name) => `  ${name}: ${env.read(name)},`),
    '}',
    'for (const [name, value] of Object.entries(settings))',
    '  if (live && !value?.trim())',
    // biome-ignore lint/suspicious/noTemplateCurlyInString: this is the text of the generated file.
    "    throw new AuthwardError('INVALID_OPTIONS', { message: `Set ${name} on the server.` })",
    '',
    '/** Your public origin. Only https: when live, so nobody can read links and cookies. */',
    'function publicOrigin(value: string | undefined): string | undefined {',
    '  if (!value) return undefined',
    ...ORIGIN_CHECK,
    "  const allowed = live ? url.protocol === 'https:' && !local : url.protocol === 'https:' || local",
    '  if (extra || !allowed)',
    "    throw new AuthwardError('INVALID_OPTIONS', {",
    "      message: 'Set AUTH_URL to your public https origin, such as https://app.example.com.',",
    '    })',
    '  return url.origin',
    '}',
  ]
}

function urlAndSecret(answers: Answers, env: EnvCode): string[] {
  const origin =
    answers.mode === 'production' ? 'publicOrigin(settings.AUTH_URL)' : env.read('AUTH_URL')
  if (!env.inProcess) return [`  baseURL: ${origin},`, `  secret: ${env.read('AUTH_SECRET')},`]
  return answers.mode === 'production' ? [`  baseURL: ${origin},`] : []
}

/** The auth file for a Node.js, Bun or Deno server, which exports `auth`. */
export function serverAuthFile(answers: Answers, prisma: PrismaSetup): string {
  const env = envCode(answers.framework)
  const { framework, database, orm } = answers
  const code = serverDatabaseCode({ framework, database, orm, env, prisma })
  const email = emailCode(answers, env.read)
  const social = socialCode(answers, env.read)
  const plugins = pluginCode(answers)
  const imports = sortImports([
    answers.mode === 'production'
      ? "import { AuthwardError, createAuth } from '@authward/core'"
      : "import { createAuth } from '@authward/core'",
    ...env.imports,
    ...(answers.mode === 'production' && framework === 'sveltekit'
      ? ["import { building, dev } from '$app/environment'"]
      : []),
    ...plugins.imports,
    ...social.imports,
    ...email.imports,
    ...code.imports,
  ])
  return sections(imports, env.setup, productionChecks(answers, env), code.setup, email.setup, [
    '/**',
    ' * Your Authward instance. The secret comes from AUTH_SECRET and the public URL from',
    ' * AUTH_URL. Without AUTH_URL it works on localhost, on any port. Set it before you deploy.',
    ` * Docs: ${DOCS}`,
    ' */',
    'export const auth = createAuth({',
    ...urlAndSecret(answers, env),
    `  database: ${code.adapter},`,
    ...passwordCode(answers, email),
    ...social.options,
    ...plugins.options,
    ...protectionCode(answers),
    '})',
  ])
}
