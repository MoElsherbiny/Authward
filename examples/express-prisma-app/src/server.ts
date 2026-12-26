import { fromNodeHeaders, toNodeHandler } from '@authward/node'
import express from 'express'
import { auth } from './auth.ts'
import { homePage, signInPage } from './pages.ts'

const app = express()
const port = Number(process.env.PORT ?? 3000)

// Auth routes first, so no other middleware runs before them.
app.all('/api/auth/*splat', toNodeHandler(auth))

app.get('/', async (request, response) => {
  const session = await auth.api.getSession({ headers: fromNodeHeaders(request.headers) })
  if (session) response.send(homePage(session.user))
  else response.redirect('/sign-in')
})
app.get('/sign-in', (_request, response) => {
  response.send(signInPage)
})

app.listen(port, () => console.log(`Express and Prisma starter on http://localhost:${port}`))
