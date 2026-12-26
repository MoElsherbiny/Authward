import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { forwardTo, runIntegrationSuite } from '@authward/test-utils'
import { H3, HTTPError } from 'h3'
import {
  createApp,
  createError,
  createRouter,
  defineEventHandler,
  toNodeListener,
  toWebHandler,
  useBase,
} from 'h3-v1'
import { authContext, nuxtHandler } from '../src'
import { makeServer } from './server'

type Me = { user?: { email: string } | null }

/** Nitro on Nuxt 5: h3 2 with Web requests. */
function h3v2() {
  const auth = makeServer()
  const app = new H3()
  app.use(authContext(auth))
  app.all('/api/auth/**', nuxtHandler(auth))
  app.get('/me', (event) => {
    const { user } = event.context as Me
    if (!user) throw new HTTPError({ status: 401 })
    return { email: user.email }
  })
  return app
}

/** Nitro on Nuxt 3 and 4: h3 1. */
function h3v1() {
  const auth = makeServer()
  const app = createApp()
  const router = createRouter()
  app.use(defineEventHandler(authContext(auth)))
  router.use('/api/auth/**', defineEventHandler(nuxtHandler(auth)))
  router.get(
    '/me',
    defineEventHandler((event) => {
      const { user } = event.context as Me
      if (!user) throw createError({ statusCode: 401 })
      return { email: user.email }
    }),
  )
  app.use(useBase('/', router.handler))
  return app
}

runIntegrationSuite({
  name: 'nuxt (h3 2)',
  protectedPath: '/me',
  make: () => {
    const app = h3v2()
    return { fetch: async (request) => app.fetch(request) }
  },
})

runIntegrationSuite({
  name: 'nuxt (h3 1 on Node.js)',
  protectedPath: '/me',
  make: async () => {
    const server = createServer(toNodeListener(h3v1()))
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    return {
      fetch: forwardTo(`http://127.0.0.1:${(server.address() as AddressInfo).port}`),
      close: () => new Promise<void>((resolve) => server.close(() => resolve())),
    }
  },
})

runIntegrationSuite({
  name: 'nuxt (h3 1 on Web runtimes)',
  protectedPath: '/me',
  make: () => ({ fetch: toWebHandler(h3v1()) }),
})
