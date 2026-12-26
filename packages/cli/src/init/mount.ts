import type { Project } from './detect'
import { suffixFor, usesSrc } from './layout'
import type { Answers, Framework } from './options'

const MOUNT: Readonly<Partial<Record<Framework, readonly string[]>>> = {
  koa: ["import { authMiddleware } from '@authward/koa'", 'app.use(authMiddleware(auth))'],
  elysia: [
    "import { authHandler } from '@authward/elysia'",
    "app.all('/api/auth/*', authHandler(auth), { parse: 'none' })",
  ],
  adonisjs: [
    '// start/routes.ts',
    "import { authHandler } from '@authward/adonisjs'",
    "router.any('/api/auth/*', authHandler(auth))",
  ],
  'react-router': [
    'Register app/routes/api.auth.$.ts at /api/auth/* if using an explicit route config.',
  ],
  hono: [
    "import { authHandler } from '@authward/hono'",
    "app.all('/api/auth/*', authHandler(auth))",
  ],
  fastify: [
    "import { authwardFastify } from '@authward/fastify'",
    'await app.register(authwardFastify, { auth })',
  ],
  nestjs: [
    "import { AuthwardModule } from '@authward/nestjs'",
    '@Module({ imports: [AuthwardModule.forRoot({ auth })] })',
  ],
  node: [
    "import { toNodeHandler } from '@authward/node'",
    'const handleAuth = toNodeHandler(auth)',
    "// In your request handler: if (request.url?.startsWith('/api/auth/')) return handleAuth(request, response)",
  ],
}

function expressMount(project: Project): string[] {
  const major = Number(/\d+/.exec(project.dependencies.get('express') ?? '')?.[0] ?? 5)
  // Express 5 needs a name for the wildcard. Express 4 would match it as plain text.
  const path = major < 5 ? '/api/auth/*' : '/api/auth/*splat'
  return [
    "import { toNodeHandler } from '@authward/node'",
    '// Auth routes first, so no other middleware runs before them.',
    `app.all('${path}', toNodeHandler(auth))`,
  ]
}

function workerMount(answers: Answers): string[] {
  const call =
    answers.database === 'postgres'
      ? 'withAuth(c.env, c.executionCtx, (auth) => auth.handler(c.req.raw))'
      : 'getAuth(c.env).handler(c.req.raw)'
  const name = answers.database === 'postgres' ? 'withAuth' : 'getAuth'
  return [
    `import { type AuthEnv, ${name} } from './auth'`,
    'const app = new Hono<{ Bindings: AuthEnv }>()',
    `app.all('/api/auth/*', (c) => ${call})`,
  ]
}

/** The lines that serve the auth routes, for frameworks with no route file of their own. */
export function mountSteps(answers: Answers, project: Project): string[] {
  const { framework } = answers
  if (framework === 'cloudflare') return workerMount(answers)
  const lines = framework === 'express' ? expressMount(project) : (MOUNT[framework] ?? [])
  if (lines.length === 0 || framework === 'react-router') return [...lines]
  const suffix = suffixFor(project.layout, framework)
  const from =
    framework === 'adonisjs' ? (usesSrc(project.layout, framework) ? '../src' : '..') : '.'
  return [...lines.slice(0, 1), `import { auth } from '${from}/auth${suffix}'`, ...lines.slice(1)]
}

/** How to start the server so it sees the env file, for runtimes that don't read it alone. */
export function startStep(answers: Answers): string | undefined {
  const { framework } = answers
  if (framework === 'nestjs')
    return "Nest doesn't read .env by itself. Start it with `npx nest start --watch --env-file .env`."
  if (!['express', 'hono', 'fastify', 'koa', 'node', 'elysia'].includes(framework)) return undefined
  return "Node.js doesn't read .env by itself. Start your server with `node --env-file=.env <your server file>`, or `npx tsx --env-file=.env <your server file>`. Bun reads it without a flag."
}
