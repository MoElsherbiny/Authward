import { forwardTo, runIntegrationSuite } from '@authward/test-utils'
import Fastify from 'fastify'
import { authwardFastify, getSession } from '../src'
import { makeServer } from './server'

runIntegrationSuite({
  name: 'fastify',
  protectedPath: '/me',
  make: async () => {
    const app = Fastify()
    const auth = makeServer()
    await app.register(authwardFastify, { auth })
    app.get('/me', async (request, reply) => {
      const session = await getSession(auth, request, reply)
      return session ? { email: session.user.email } : reply.code(401).send()
    })
    const base = await app.listen({ port: 0, host: '127.0.0.1' })
    return { fetch: forwardTo(base), close: () => app.close() }
  },
})
