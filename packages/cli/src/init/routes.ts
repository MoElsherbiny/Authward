import { posix } from 'node:path'
import type { InitFile } from './files'
import type { Framework } from './options'

type Route = readonly [string, string, string, ...string[]]
const routes: Partial<Record<Framework, Route>> = {
  sveltekit: [
    'src/hooks.server.ts',
    'authHandle',
    'export const handle = authHandle(auth, { building })',
    "import { building } from '$app/environment'",
  ],
  astro: [
    'src/pages/api/auth/[...all].ts',
    'astroHandler',
    'export const prerender = false\nexport const ALL = astroHandler(auth)',
  ],
  nuxt: [
    'server/api/auth/[...all].ts',
    'nuxtHandler',
    'export default defineEventHandler(nuxtHandler(auth))',
  ],
  'react-router': [
    'app/routes/api.auth.$.ts',
    'authRoute',
    'export const { loader, action } = authRoute(auth)',
  ],
  'tanstack-start': [
    'src/routes/api/auth/$.ts',
    'authHandlers',
    "export const Route = createFileRoute('/api/auth/$')({ server: { handlers: authHandlers(auth) } })",
    "import { createFileRoute } from '@tanstack/react-router'",
  ],
  'solid-start': [
    'src/routes/api/auth/[...auth].ts',
    'authHandlers',
    'export const { GET, POST, PUT, PATCH, DELETE, OPTIONS } = authHandlers(auth)',
  ],
  qwik: [
    'src/routes/api/auth/[...auth]/index.ts',
    'authEndpoint',
    'export const onRequest = authEndpoint(auth)',
  ],
}

/** Construct a route with an import relative to the actual generated server module. */
export function frameworkRoute(framework: Framework, auth: string): InitFile | undefined {
  const route = routes[framework]
  if (!route) return undefined
  const [path, handler, body, ...extra] = route
  const relative = posix.relative(posix.dirname(path), auth.slice(0, -3))
  const file = relative.startsWith('.') ? relative : `./${relative}`
  return {
    path,
    text: [
      ...extra,
      `import { ${handler} } from '@authward/${framework}'`,
      `import { auth } from '${file}'`,
      '',
      body,
      '',
    ].join('\n'),
  }
}
