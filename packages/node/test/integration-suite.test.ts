import { createServer, type RequestListener } from 'node:http'
import type { AddressInfo } from 'node:net'
import { forwardTo, runIntegrationSuite } from '@authward/test-utils'
import express from 'express'
import { getSession, toNodeHandler } from '../src'
import { makeServer } from './server'

async function serve(listener: RequestListener) {
  const server = createServer(listener)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return {
    fetch: forwardTo(`http://127.0.0.1:${(server.address() as AddressInfo).port}`),
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  }
}

function expressApp(...parsers: express.RequestHandler[]) {
  const auth = makeServer()
  const app = express()
  for (const parser of parsers) app.use(parser)
  app.all('/api/auth/*splat', toNodeHandler(auth))
  app.get('/me', async (request, response) => {
    const session = await getSession(auth, request, response)
    if (session) response.json({ email: session.user.email })
    else response.status(401).end()
  })
  return app
}

runIntegrationSuite({ name: 'node', make: () => serve(toNodeHandler(makeServer())) })

runIntegrationSuite({
  name: 'express',
  protectedPath: '/me',
  make: () => serve(expressApp()),
})

runIntegrationSuite({
  name: 'express after its body parsers',
  protectedPath: '/me',
  make: () => serve(expressApp(express.json(), express.urlencoded({ extended: true }))),
})

runIntegrationSuite({
  name: 'express after parsers that leave an empty body, as Express 4 does',
  protectedPath: '/me',
  make: () =>
    serve(
      expressApp(express.json(), (request, _response, next) => {
        request.body ??= {}
        next()
      }),
    ),
})
