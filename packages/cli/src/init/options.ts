import { type Choice, CliError } from '../io'

export type Framework =
  | 'next'
  | 'hono'
  | 'cloudflare'
  | 'express'
  | 'node'
  | 'fastify'
  | 'nestjs'
  | 'koa'
  | 'elysia'
  | 'adonisjs'
  | 'sveltekit'
  | 'astro'
  | 'nuxt'
  | 'qwik'
  | 'solid-start'
  | 'tanstack-start'
  | 'react-router'
export type Database =
  'postgres' | 'mysql' | 'sqlite' | 'turso' | 'sqlserver' | 'd1' | 'mongodb' | 'memory'
export type Orm = 'drizzle' | 'prisma' | 'kysely' | 'none'
export type Ui = 'react' | 'vue' | 'solid' | 'svelte' | 'angular' | 'native' | 'none'
export type Agent = 'all' | 'claude' | 'agents'
/** Where the app runs, which decides the header that holds the visitor's IP. */
export type Host = 'vercel' | 'cloudflare' | 'fly' | 'proxy' | 'unknown'
/** How the generated server sends email. */
export type Email = 'console' | 'resend' | 'postmark' | 'sendgrid' | 'ses' | 'smtp' | 'none'

export const FRAMEWORKS: readonly Choice<Framework>[] = [
  { value: 'next', label: 'Next.js', hint: 'App Router' },
  { value: 'hono', label: 'Hono', hint: 'Node.js, Bun or Deno' },
  { value: 'cloudflare', label: 'Cloudflare Workers', hint: 'with Hono' },
  { value: 'express', label: 'Express' },
  { value: 'fastify', label: 'Fastify' },
  { value: 'nestjs', label: 'NestJS' },
  { value: 'koa', label: 'Koa' },
  { value: 'elysia', label: 'Elysia' },
  { value: 'adonisjs', label: 'AdonisJS' },
  { value: 'sveltekit', label: 'SvelteKit' },
  { value: 'astro', label: 'Astro' },
  { value: 'nuxt', label: 'Nuxt' },
  { value: 'qwik', label: 'Qwik City' },
  { value: 'solid-start', label: 'SolidStart' },
  { value: 'tanstack-start', label: 'TanStack Start' },
  { value: 'react-router', label: 'React Router / Remix' },
  { value: 'node', label: 'Node.js', hint: 'node:http, no framework' },
]

export const DATABASES: readonly Choice<Database>[] = [
  { value: 'postgres', label: 'PostgreSQL', hint: 'Supabase, Neon, RDS and any host' },
  { value: 'mysql', label: 'MySQL', hint: 'PlanetScale, RDS and any host' },
  { value: 'sqlite', label: 'SQLite', hint: 'a local file' },
  { value: 'turso', label: 'Turso', hint: 'libSQL, hosted or a local file' },
  { value: 'sqlserver', label: 'SQL Server', hint: 'with Prisma' },
  { value: 'd1', label: 'Cloudflare D1' },
  { value: 'mongodb', label: 'MongoDB' },
  { value: 'memory', label: 'In memory', hint: 'for tests and trying it out; nothing is saved' },
]

export const ORMS: readonly Choice<Orm>[] = [
  { value: 'drizzle', label: 'Drizzle' },
  { value: 'prisma', label: 'Prisma' },
  { value: 'kysely', label: 'Kysely', hint: 'npx @authward/cli migrate creates the tables' },
]

export const UIS: readonly Choice<Ui>[] = [
  { value: 'none', label: 'No screens', hint: 'build your own with the client' },
  { value: 'react', label: 'React' },
  { value: 'vue', label: 'Vue' },
  { value: 'solid', label: 'Solid' },
  { value: 'svelte', label: 'Svelte' },
  { value: 'angular', label: 'Angular' },
  { value: 'native', label: 'React Native and Expo' },
]

export const AGENTS: readonly Choice<Agent>[] = [
  { value: 'all', label: 'All', hint: '.claude/skills and .agents/skills' },
  { value: 'claude', label: 'Claude Code', hint: '.claude/skills' },
  { value: 'agents', label: 'Codex, Cursor and other tools', hint: '.agents/skills' },
]

export const HOSTS: readonly Choice<Host>[] = [
  { value: 'unknown', label: "Not sure yet, or it's something else" },
  { value: 'vercel', label: 'Vercel' },
  { value: 'cloudflare', label: 'Behind Cloudflare' },
  { value: 'fly', label: 'Fly.io' },
  { value: 'proxy', label: 'Behind my own proxy', hint: 'nginx or similar, setting X-Real-IP' },
]

export const EMAILS: readonly Choice<Email>[] = [
  { value: 'console', label: 'Print links in the terminal', hint: 'for development' },
  { value: 'resend', label: 'Resend' },
  { value: 'postmark', label: 'Postmark' },
  { value: 'sendgrid', label: 'SendGrid' },
  { value: 'ses', label: 'Amazon SES' },
  { value: 'smtp', label: 'SMTP', hint: 'with Nodemailer' },
  { value: 'none', label: 'No email', hint: 'no password reset or verification' },
]

/** The senders that work with each framework. A Worker can't open an SMTP connection. */
export function emailsFor(framework: Framework): readonly Choice<Email>[] {
  return framework === 'cloudflare' ? EMAILS.filter((choice) => choice.value !== 'smtp') : EMAILS
}

/** The databases that work with each framework. A Worker reaches only some of them. */
export function databasesFor(framework: Framework): readonly Choice<Database>[] {
  const worker = framework === 'cloudflare'
  const allowed: readonly Database[] = worker
    ? ['d1', 'postgres', 'turso', 'memory']
    : ['postgres', 'mysql', 'sqlite', 'turso', 'sqlserver', 'mongodb', 'memory']
  return DATABASES.filter((choice) => allowed.includes(choice.value))
}

/** The ORMs that work with each database. The first one is the default. */
export function ormsFor(database: Database, framework: Framework): readonly Orm[] {
  if (database === 'mongodb' || database === 'memory') return ['none']
  if (database === 'sqlserver') return ['prisma']
  // The Kysely driver for libSQL needs Node.js, so a Worker reaches Turso through Drizzle.
  if (framework === 'cloudflare' && database === 'turso') return ['drizzle']
  // Prisma can't migrate a Turso or D1 database, and its Worker setup needs its own build step.
  if (framework === 'cloudflare' || database === 'd1' || database === 'turso')
    return ['drizzle', 'kysely']
  return ['drizzle', 'prisma', 'kysely']
}

/** Every answer `init` needs. */
export interface Answers {
  readonly framework: Framework
  readonly database: Database
  readonly orm: Orm
  readonly ui: Ui
  readonly plugins: boolean
  /** Installation path selected by the developer. */
  readonly mode: 'quick' | 'production' | 'custom'
  /** Optional integrations enabled independently. */
  readonly features: readonly string[]
  /** Primary sign-in methods to configure. */
  readonly methods: readonly string[]
  /** Where the app runs. */
  readonly host: Host
  /** How verification and password reset emails are sent. `none` without password sign-in. */
  readonly email: Email
  readonly skills: boolean
  readonly agent: Agent
}

/** Checks a value from a flag against a list, with a message that names the choices. */
export function pick<T extends string>(
  flag: string,
  value: string | undefined,
  choices: readonly Choice<T>[],
): T | undefined {
  if (value === undefined) return undefined
  const found = choices.find((choice) => choice.value === value)
  if (found) return found.value
  const names = choices.map((choice) => choice.value).join(', ')
  throw new CliError(`Unknown --${flag} "${value}". Use one of: ${names}.`)
}
