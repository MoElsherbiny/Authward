import type { EmailCode } from './email-code'
import { socialProviders } from './methods'
import type { Answers, Host } from './options'

/** The header each host sets to the visitor's IP, and that a visitor can't fake. */
const IP_HEADERS: Readonly<Partial<Record<Host, string>>> = {
  vercel: 'x-vercel-forwarded-for',
  cloudflare: 'cf-connecting-ip',
  fly: 'fly-client-ip',
  proxy: 'x-real-ip',
}

/** Joins groups of lines with a blank line between them. */
export function sections(...groups: readonly (readonly string[])[]): string {
  return `${groups
    .filter((group) => group.length > 0)
    .map((group) => group.join('\n'))
    .join('\n\n')}\n`
}

/** Merges imports of the same module, and sorts them by module name. */
export function sortImports(lines: readonly string[]): string[] {
  const named = new Map<string, Set<string>>()
  const others: [string, string][] = []
  for (const line of new Set(lines)) {
    const match = /^import (?:\{ (.+) \}|.+) from '(.+)'$/.exec(line)
    const from = match?.[2] ?? line
    if (match?.[1] === undefined) others.push([from, line])
    else named.set(from, new Set([...(named.get(from) ?? []), ...match[1].split(', ')]))
  }
  const byName = (name: string): string => name.replace(/^type /, '').toLowerCase()
  for (const [from, names] of named) {
    const list = [...names].sort((a, b) => byName(a).localeCompare(byName(b)))
    others.push([from, `import { ${list.join(', ')} } from '${from}'`])
  }
  return others.sort(([a], [b]) => a.localeCompare(b)).map(([, line]) => line)
}

/** The plugins the chosen features need. */
export function pluginCode(answers: Answers): { imports: string[]; options: string[] } {
  const names = [
    ...(answers.features.includes('two-factor') ? ['twoFactor'] : []),
    ...(answers.features.includes('audit') ? ['auditLog'] : []),
  ]
  const imports = names.length ? [`import { ${names.join(', ')} } from '@authward/plugins'`] : []
  if (answers.features.includes('passkey')) {
    imports.push("import { passkey } from '@authward/passkey'")
    names.push('passkey')
  }
  const options = names.length ? [`  plugins: [${names.map((n) => `${n}()`).join(', ')}],`] : []
  return { imports, options }
}

/** The email and password options, with the email callbacks when there are any. */
export function passwordCode(answers: Answers, email: EmailCode): string[] {
  if (!answers.methods.includes('password')) return []
  const verify = email.verify
    ? [`  emailVerification: { sendVerificationEmail: ${email.verify} },`]
    : []
  if (!email.reset) return ['  emailAndPassword: { enabled: true },', ...verify]
  return [
    '  emailAndPassword: {',
    '    enabled: true,',
    `    sendResetPassword: ${email.reset},`,
    '  },',
    ...verify,
  ]
}

/** The social providers. Each one stays off until its client id is set. */
export function socialCode(
  answers: Answers,
  read: (name: string) => string,
): { imports: string[]; options: string[] } {
  const names = socialProviders(answers)
  if (names.length === 0) return { imports: [], options: [] }
  // A live Worker must have every provider it lists, so core refuses to start without an id.
  if (answers.framework === 'cloudflare' && answers.mode === 'production')
    return {
      imports: [`import { ${names.join(', ')} } from '@authward/core/social-providers'`],
      options: [
        '  socialProviders: [',
        ...names.map((name) => {
          const prefix = `env.${name.toUpperCase()}`
          return `    ${name}({ clientId: ${prefix}_CLIENT_ID, clientSecret: ${prefix}_CLIENT_SECRET }),`
        }),
        '  ],',
      ],
    }
  const providers = names.flatMap((name) => {
    const id = read(`${name.toUpperCase()}_CLIENT_ID`)
    const secret = read(`${name.toUpperCase()}_CLIENT_SECRET`)
    // TypeScript can't tell that a second call returns the same value.
    const known = id.endsWith(')') ? " ?? ''" : ''
    return [
      `    ...(${id}`,
      `      ? [${name}({ clientId: ${id}${known}, clientSecret: ${secret} ?? '' })]`,
      '      : []),',
    ]
  })
  return {
    imports: [`import { ${names.join(', ')} } from '@authward/core/social-providers'`],
    options: [
      '  // Each provider turns on once its client id is set.',
      '  socialProviders: [',
      ...providers,
      '  ],',
    ],
  }
}

/**
 * Rate-limit storage and the client IP header. Limits count per IP, so they need a header
 * your host sets. Serverless hosts start many copies of the app, so counts go in the database.
 */
export function protectionCode(answers: Answers): string[] {
  const worker = answers.framework === 'cloudflare'
  const header = worker ? 'cf-connecting-ip' : IP_HEADERS[answers.host]
  const shared =
    answers.database !== 'memory' &&
    (worker || answers.host === 'vercel' || answers.mode === 'production')
  return [
    ...(shared
      ? [
          '  // Counted in the database, so limits and account lockout hold across every instance.',
          "  rateLimit: { storage: 'database' },",
        ]
      : []),
    ...(header
      ? [
          "  // Your host sets this header to the visitor's IP. Rate limits count by it.",
          `  advanced: { ipAddressHeaders: ['${header}'] },`,
        ]
      : []),
  ]
}
