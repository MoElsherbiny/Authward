import { runIntegrationSuite } from '@authward/test-utils'
import { Hono } from 'hono'
import { type AuthVariables, authHandler, requireSession, sessionMiddleware } from '../src'
import { makeServer } from './server'

runIntegrationSuite({
  name: 'hono',
  protectedPath: '/me',
  make: () => {
    const auth = makeServer()
    const app = new Hono<{ Variables: AuthVariables<{ email: string }> }>()
    app.all('/api/auth/*', authHandler(auth))
    app.use('/me', sessionMiddleware(auth), requireSession())
    app.get('/me', (c) => c.json({ email: c.get('user')?.email }))
    return { fetch: async (request) => app.request(request) }
  },
})
