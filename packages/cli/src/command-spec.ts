import { type ParseArgsConfig, parseArgs } from 'node:util'
import { CliError, type CliFlags } from './io'

/** One command: what it does, how to call it and the options it takes. */
interface CommandSpec {
  readonly usage: string
  readonly summary: string
  readonly options: readonly Flag[]
}

type OptionTypes = NonNullable<ParseArgsConfig['options']>

/** Every option of every command, for the argument parser. */
const OPTIONS = {
  mode: { type: 'string' },
  preview: { type: 'boolean' },
  methods: { type: 'string' },
  features: { type: 'string' },
  framework: { type: 'string' },
  database: { type: 'string' },
  orm: { type: 'string' },
  email: { type: 'string' },
  host: { type: 'string' },
  ui: { type: 'string' },
  plugins: { type: 'boolean' },
  skills: { type: 'boolean' },
  agent: { type: 'string' },
  pm: { type: 'string' },
  install: { type: 'boolean' },
  production: { type: 'boolean' },
  config: { type: 'string' },
  adapter: { type: 'string' },
  provider: { type: 'string' },
  output: { type: 'string' },
  schema: { type: 'string' },
  check: { type: 'boolean' },
  diff: { type: 'boolean' },
  dir: { type: 'string' },
  overwrite: { type: 'boolean' },
  verbose: { type: 'boolean' },
  yes: { type: 'boolean', short: 'y' },
  version: { type: 'boolean', short: 'v' },
  help: { type: 'boolean', short: 'h' },
} as const satisfies OptionTypes

type Flag = keyof typeof OPTIONS

const DESCRIPTIONS: Readonly<Record<Flag, readonly [string, ...string[]]>> = {
  mode: ['--mode <name>', 'quick, production or custom'],
  preview: ['--preview', 'Show setup without changes'],
  methods: ['--methods <list>', 'Comma-separated password,google,github'],
  features: ['--features <list>', 'Comma-separated two-factor,audit,passkey or none'],
  framework: [
    '--framework <name>',
    'next, hono, cloudflare, express, fastify, nestjs, node, koa,',
    'elysia, adonisjs, sveltekit, astro, nuxt, qwik, solid-start,',
    'tanstack-start or react-router',
  ],
  database: [
    '--database <name>',
    'postgres, mysql, sqlite, turso, sqlserver, d1, mongodb or memory',
  ],
  orm: ['--orm <name>', 'drizzle, prisma or kysely. Default: the one your project uses'],
  email: [
    '--email <name>',
    'console, resend, postmark, sendgrid, ses, smtp or none.',
    'Default: console, which prints links in the terminal',
  ],
  host: [
    '--host <name>',
    'vercel, cloudflare, fly, proxy or unknown. Sets the header with',
    "the visitor's IP, which rate limits need",
  ],
  ui: ['--ui <name>', 'none, react, vue, solid, svelte, angular or native. Default: none'],
  plugins: ['--no-plugins', 'Leave out the two-factor and audit log plugins'],
  skills: ['--no-skills', 'Leave out the AI agent skills'],
  agent: [
    '--agent <name>',
    'all, claude (.claude/skills) or agents (.agents/skills). Default: all',
  ],
  pm: ['--pm <name>', 'npm, pnpm, yarn or bun. Default: from your lockfile'],
  install: ['--no-install', "Write the files, but don't run the package manager"],
  production: ['--production', 'Require production checks, and fail on warnings'],
  config: [
    '--config <path>',
    'Your auth file. Default: auth.ts, src/auth.ts, lib/auth.ts and more',
  ],
  adapter: ['--adapter <name>', 'drizzle, prisma or sql. Default: from your auth file'],
  provider: ['--provider <name>', 'The database, such as pg, postgresql or mysql'],
  output: ['--output <path>', 'The file to write, or to check'],
  schema: ['--schema <name>', 'The PostgreSQL or SQL Server schema for the tables'],
  check: ['--check', 'Write nothing, and exit with 1 when the file is out of date'],
  diff: ['--diff', 'Write only what changed since the last SQL file'],
  dir: ['--dir <path>', 'The folder to copy into. Default: components/authward'],
  overwrite: ['--overwrite', 'Replace files that are already there'],
  verbose: ['--verbose', "Show the full error when your auth file can't be loaded"],
  yes: ['-y, --yes', "Don't ask before writing files or changing the database"],
  version: ['-v, --version', 'Print the version of this CLI'],
  help: ['-h, --help', 'Show help, for one command after its name'],
}

/** The commands, in the order help lists them. */
const COMMANDS: Readonly<Record<string, CommandSpec>> = {
  init: {
    usage: 'init [options]',
    summary: 'Set up Authward: pick your framework and database, install what they need',
    options: [
      'mode',
      'preview',
      'methods',
      'features',
      'framework',
      'database',
      'orm',
      'email',
      'host',
      'ui',
      'plugins',
      'skills',
      'agent',
      'pm',
      'install',
      'yes',
    ],
  },
  skills: {
    usage: 'skills add [options]',
    summary: 'Add the AI agent skills of your Authward packages: skills add',
    options: ['agent', 'overwrite'],
  },
  generate: {
    usage: 'generate [options]',
    summary: 'Write the schema your setup needs: Drizzle, Prisma or SQL',
    options: [
      'config',
      'adapter',
      'provider',
      'output',
      'schema',
      'check',
      'diff',
      'verbose',
      'yes',
    ],
  },
  migrate: {
    usage: 'migrate [options]',
    summary: 'Create missing tables, columns and indexes (Kysely adapter)',
    options: ['config', 'verbose', 'yes'],
  },
  secret: { usage: 'secret', summary: 'Print a new secret for AUTH_SECRET', options: [] },
  reseal: {
    usage: 'reseal [options]',
    summary: 'After a rotation, move stored values to the new secret and report what is left',
    options: ['config', 'preview', 'verbose', 'yes'],
  },
  doctor: {
    usage: 'doctor [options]',
    summary: 'Check your setup for security mistakes and a schema that needs changes',
    options: ['production', 'config', 'output', 'provider', 'schema', 'verbose'],
  },
  upgrade: {
    usage: 'upgrade [options]',
    summary: 'Move every Authward package of this project to one version',
    options: ['pm', 'preview', 'yes'],
  },
  ui: {
    usage: 'ui add <screen...> | ui list [options]',
    summary: 'Copy the React screens into your project: ui add sign-in, ui list',
    options: ['dir', 'overwrite', 'yes'],
  },
  mcp: {
    usage: 'mcp',
    summary: 'Serve the docs of your installed packages to AI tools (MCP over stdio)',
    options: [],
  },
}

function optionLines(flags: readonly Flag[]): string[] {
  return flags.flatMap((flag) => {
    const [name, ...text] = DESCRIPTIONS[flag]
    return text.map((line, index) => `  ${(index === 0 ? name : '').padEnd(20)}${line}`)
  })
}

/** The help for one command: how to call it and only the options it takes. */
export function commandHelp(name: string): string | undefined {
  const spec = COMMANDS[name]
  if (!spec) return undefined
  return [
    `Usage: npx @authward/cli ${spec.usage}`,
    '',
    spec.summary,
    '',
    'Options',
    ...optionLines([...spec.options, 'help']),
  ].join('\n')
}

/** The help text, shown for `--help` and for an unknown command. */
export const HELP: string = [
  'Usage: npx @authward/cli <command> [options]',
  '',
  'Commands',
  ...Object.entries(COMMANDS).map(([name, spec]) => `  ${name.padEnd(11)}${spec.summary}`),
  '',
  'Run `npx @authward/cli <command> --help` for the options of one command.',
  '',
  'Options',
  ...optionLines(['version', 'help']),
].join('\n')

/** Explains an option given to a command that doesn't take it, or `undefined` when all fit. */
export function misplacedOption(command: string, given: readonly string[]): string | undefined {
  const allowed = new Set<string>(COMMANDS[command]?.options)
  const wrong = given.find((flag) => !allowed.has(flag))
  if (wrong === undefined) return undefined
  const owners = Object.entries(COMMANDS)
    .filter(([, spec]) => spec.options.some((flag) => flag === wrong))
    .map(([name]) => name)
  return `\`${command}\` has no --${wrong} option. It belongs to ${owners.join(', ')}. Run \`npx @authward/cli ${command} --help\`.`
}

/** Splits the arguments into the command, its words and its options. */
export function parseCommand(argv: readonly string[]): {
  command: string | undefined
  args: string[]
  flags: CliFlags
  help: boolean
  version: boolean
} {
  try {
    const { values, positionals } = parseArgs({
      args: [...argv],
      options: OPTIONS,
      allowPositionals: true,
      allowNegative: true,
    })
    const { help = false, version = false, ...flags } = values
    return { command: positionals[0], args: positionals.slice(1), flags, help, version }
  } catch (error) {
    throw new CliError((error as Error).message)
  }
}
