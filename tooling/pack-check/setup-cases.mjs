/** Every framework `init` offers, checked in Quick Start mode. */
export const FRAMEWORKS = [
  'next',
  'node',
  'cloudflare',
  'express',
  'fastify',
  'nestjs',
  'hono',
  'koa',
  'elysia',
  'adonisjs',
  'sveltekit',
  'astro',
  'nuxt',
  'qwik',
  'solid-start',
  'tanstack-start',
  'react-router',
]

const quick = FRAMEWORKS.map((framework) => ({
  name: `quick-${framework}`,
  framework,
  flags: ['--mode', 'quick'],
  run: 'memory',
}))

/** One database setup. `run` names the database it is started against; without it, only types. */
function stack(framework, database, orm, run, extra = []) {
  return {
    name: [framework, database, orm, ...extra.filter((flag) => !flag.startsWith('--'))]
      .filter(Boolean)
      .join('-')
      .replaceAll(',', '+'),
    framework,
    database,
    orm,
    flags: ['--database', database, ...(orm ? ['--orm', orm] : []), ...extra],
    run,
  }
}

/**
 * One app per UI kit. `init` writes no screens, so the app gets what the docs tell people to
 * write, and React also the screens `ui add` copies. All of it has to be in the install plan.
 */
const screens = ['react', 'vue', 'solid', 'svelte', 'angular', 'native'].map((ui) => ({
  name: `ui-${ui}`,
  framework: 'next',
  flags: ['--mode', 'quick', '--ui', ui],
  ui,
}))

const PRODUCTION = ['--mode', 'production', '--methods', 'password,google,github']
const ALL_PLUGINS = ['--features', 'two-factor,audit,passkey']

/** What the smoke test generates, type-checks and, where it can, starts. */
export const CASES = [
  ...quick,
  ...screens,
  stack('express', 'postgres', 'drizzle', 'postgres'),
  stack('fastify', 'postgres', 'kysely', 'postgres'),
  stack('express', 'postgres', 'prisma', 'postgres'),
  stack('next', 'postgres', 'drizzle', 'postgres', ['--host', 'vercel', ...ALL_PLUGINS]),
  stack('hono', 'sqlite', 'drizzle', 'sqlite'),
  stack('koa', 'sqlite', 'kysely', 'sqlite'),
  stack('express', 'sqlite', 'prisma', 'libsql'),
  stack('hono', 'turso', 'drizzle', 'libsql'),
  stack('node', 'turso', 'kysely', 'libsql'),
  stack('cloudflare', 'd1', 'drizzle', 'd1', ALL_PLUGINS),
  stack('cloudflare', 'd1', 'kysely', 'd1'),
  stack('cloudflare', 'postgres', 'drizzle', 'postgres'),
  stack('cloudflare', 'postgres', 'kysely', 'postgres'),
  // No MySQL, SQL Server, MongoDB or Turso server runs here, so these are type-checked only.
  stack('node', 'mysql', 'drizzle'),
  stack('node', 'mysql', 'kysely'),
  stack('node', 'mysql', 'prisma'),
  stack('node', 'sqlserver', 'prisma'),
  stack('node', 'mongodb'),
  stack('cloudflare', 'turso', 'drizzle'),
  stack('next', 'mysql', 'prisma', undefined, [...PRODUCTION, '--email', 'resend']),
  stack('sveltekit', 'postgres', 'kysely', undefined, [...PRODUCTION, '--email', 'smtp']),
  stack('astro', 'turso', 'drizzle', undefined, [...PRODUCTION, '--email', 'ses']),
  stack('nuxt', 'sqlite', 'prisma', undefined, [...PRODUCTION, '--email', 'postmark']),
  stack('cloudflare', 'd1', 'drizzle', undefined, [...PRODUCTION, '--email', 'sendgrid']),
  stack('cloudflare', 'postgres', 'kysely', undefined, [...PRODUCTION, '--email', 'resend']),
]
