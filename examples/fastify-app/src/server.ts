import { authwardFastify } from '@authward/fastify'
import { fromNodeHeaders } from '@authward/node'
import Fastify from 'fastify'
import { auth, greeting, port, signInPage } from './auth.ts'

const app = Fastify()
await app.register(authwardFastify, { auth })

app.get('/', async (request, reply) => {
  const page = await greeting(fromNodeHeaders(request.headers))
  return page ? reply.type('text/html').send(page) : reply.redirect('/sign-in')
})
app.get('/sign-in', (_request, reply) => reply.type('text/html').send(signInPage))

await app.listen({ port, host: '127.0.0.1' })
console.log(`Fastify example on http://localhost:${port}`)
