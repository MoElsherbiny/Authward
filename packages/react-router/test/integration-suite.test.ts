import { runIntegrationSuite } from '@authward/test-utils'
import { createContext, createRequestHandler, type ServerBuild } from 'react-router'
import { authRoute, loadSession, type ServerSession, sessionMiddleware } from '../src'
import { makeServer } from './server'

type Auth = ReturnType<typeof makeServer>

/** React Router's own server runtime over the build its compiler would emit for these routes. */
function serve(routes: Record<string, { path?: string; parentId?: string; module: object }>) {
  const build = {
    entry: { module: { default: () => new Response('page') } },
    routes: Object.fromEntries(Object.entries(routes).map(([id, route]) => [id, { id, ...route }])),
    assets: { entry: { imports: [], module: '' }, routes: {}, url: '', version: '1' },
    // Middleware is opt-in on version 7 and always on in version 8.
    future: { v8_middleware: true },
    basename: '/',
    publicPath: '/',
    assetsBuildDirectory: '',
    ssr: true,
    isSpaMode: false,
    prerender: [],
    routeDiscovery: { mode: 'initial' },
  } as unknown as ServerBuild
  const handler = createRequestHandler(build, 'test')
  return { fetch: (request: Request) => handler(request) }
}

const answer = (session: ServerSession<Auth['options']>, headers?: Headers) =>
  session
    ? Response.json({ email: session.user.email }, headers ? { headers } : {})
    : Response.json(null, { status: 401 })

runIntegrationSuite({
  name: 'react-router with middleware',
  protectedPath: '/me',
  make: () => {
    const auth = makeServer()
    const context = createContext<ServerSession<Auth['options']>>(null)
    return serve({
      root: { path: '', module: { middleware: [sessionMiddleware(auth, context)] } },
      auth: { path: 'api/auth/*', parentId: 'root', module: authRoute(auth) },
      me: {
        path: 'me',
        parentId: 'root',
        module: {
          loader: (args: {
            context: { get(key: typeof context): ServerSession<Auth['options']> }
          }) => answer(args.context.get(context)),
        },
      },
    })
  },
})

runIntegrationSuite({
  name: 'react-router with loadSession',
  protectedPath: '/me',
  make: () => {
    const auth = makeServer()
    return serve({
      auth: { path: 'api/auth/*', module: authRoute(auth) },
      me: {
        path: 'me',
        module: {
          loader: async ({ request }: { request: Request }) => {
            const { session, headers } = await loadSession(auth, request)
            return answer(session, headers)
          },
        },
      },
    })
  },
})
