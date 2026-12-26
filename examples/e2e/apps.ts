/** One example app under test. */
export interface ExampleApp {
  readonly name: string
  readonly dir: string
  readonly port: number
  /** Starts the app on its port. The build it needs, if any, comes first. */
  readonly command: string
  /** A page that answers 200 to a signed-out visitor, which is how Playwright knows it is up. */
  readonly ready: string
  /** The database file of a starter. */
  readonly databaseUrl?: string
}

const node = (name: string, dir: string, port: number, entry = 'server.ts'): ExampleApp => ({
  name,
  dir,
  port,
  command: `node ../${dir}/src/${entry}`,
  ready: '/sign-in',
})

/** The apps that share one sign-in flow, on the memory adapter. */
export const APPS: readonly ExampleApp[] = [
  node('express', 'express-app', 4101),
  node('fastify', 'fastify-app', 4102),
  node('hono', 'hono-app', 4103),
  node('nestjs', 'nestjs-app', 4104),
  {
    name: 'next',
    dir: 'next-app',
    port: 4105,
    command: 'pnpm --dir ../next-app start --port 4105',
    // Its screens live under /auth. A 404 at /sign-in would never count as ready.
    ready: '/auth/sign-in',
  },
  node('koa', 'koa-app', 4106),
  node('fetch', 'fetch-app', 4107, 'node.ts'),
  node('vue', 'vue-app', 4108),
]

/** Where a starter's terminal output goes, for the test to find the emailed link in. */
export const logFile = (name: string): string => `test-results-logs/${name}.log`

const starter = (
  name: string,
  port: number,
  scripts: readonly string[],
  databaseUrl: string,
): ExampleApp => ({
  name,
  dir: `${name}-app`,
  port,
  // Tables first, then the build: a server that starts before them fails the first sign-up.
  command: `node start-logged.mjs ${logFile(name)} "${scripts
    .map((script) => `pnpm --dir ../${name}-app ${script}`)
    .join(' && ')}"`,
  ready: '/sign-in',
  databaseUrl,
})

/** The starters with a real database, email links and a custom field. */
export const STARTERS: readonly ExampleApp[] = [
  starter('next-drizzle', 4111, ['db:migrate', 'build', 'start --port 4111'], 'file:e2e.db'),
  starter('express-prisma', 4112, ['db:migrate', 'start'], 'file:./prisma/e2e.db'),
  starter('hono-d1', 4113, ['db:migrate', 'dev --port 4113'], ''),
]
