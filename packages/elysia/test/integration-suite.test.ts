import { runIntegrationSuite } from '@authward/test-utils'
import { Elysia } from 'elysia'
import { authHandler, requireSession, sessionResolver } from '../src'
import { makeServer } from './server'

runIntegrationSuite({
  name: 'elysia',
  protectedPath: '/me',
  make: () => {
    const auth = makeServer()
    const app = new Elysia()
      .all('/api/auth/*', authHandler(auth), { parse: 'none' })
      .resolve(sessionResolver<{ email: string }>(auth))
      .get('/me', ({ user }) => ({ email: user?.email }), { beforeHandle: requireSession() })
    return { fetch: (request) => app.handle(request) }
  },
})
