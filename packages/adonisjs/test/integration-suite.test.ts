import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { AppFactory } from '@adonisjs/core/factories/app'
import { ServerFactory } from '@adonisjs/core/factories/http'
import type { HttpContext } from '@adonisjs/core/http'
import { forwardTo, runIntegrationSuite } from '@authward/test-utils'
import { authHandler, requireSession, sessionMiddleware } from '../src'
import { makeServer } from './server'

runIntegrationSuite({
  name: 'adonisjs',
  protectedPath: '/me',
  make: async () => {
    const auth = makeServer()
    const app = new AppFactory().create(new URL('./', import.meta.url))
    await app.init()
    const adonis = new ServerFactory().merge({ app }).create()
    const router = adonis.getRouter()
    router.any('/api/auth/*', authHandler(auth))
    router
      .get('/me', ({ authward }: HttpContext) => ({
        email: (authward?.user as { email: string } | null)?.email,
      }))
      .use([sessionMiddleware(auth), requireSession()])
    await adonis.boot()
    const server = createServer((req, res) => adonis.handle(req, res))
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    return {
      fetch: forwardTo(`http://127.0.0.1:${(server.address() as AddressInfo).port}`),
      close: () => new Promise<void>((resolve) => server.close(() => resolve())),
    }
  },
})
