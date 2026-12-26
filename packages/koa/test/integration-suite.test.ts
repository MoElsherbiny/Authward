import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { forwardTo, runIntegrationSuite } from '@authward/test-utils'
import Koa from 'koa'
import { type AuthState, authMiddleware, requireSession, sessionMiddleware } from '../src'
import { makeServer } from './server'

runIntegrationSuite({
  name: 'koa',
  protectedPath: '/me',
  make: async () => {
    const auth = makeServer()
    const app = new Koa<AuthState<{ email: string }>>()
    app.use(authMiddleware(auth))
    app.use(sessionMiddleware(auth))
    app.use(async (ctx, next) => (ctx.path === '/me' ? requireSession()(ctx, next) : next()))
    app.use((ctx) => {
      ctx.body = { email: ctx.state.user?.email }
    })
    const server = createServer(app.callback())
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    return {
      fetch: forwardTo(`http://127.0.0.1:${(server.address() as AddressInfo).port}`),
      close: () => new Promise<void>((resolve) => server.close(() => resolve())),
    }
  },
})
