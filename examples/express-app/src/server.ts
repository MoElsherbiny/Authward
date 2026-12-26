import { fromNodeHeaders, toNodeHandler } from '@authward/node'
import express from 'express'
import { auth, greeting, port, signInPage } from './auth.ts'

const app = express()

// Auth routes first. They also work after express.json().
app.all('/api/auth/*splat', toNodeHandler(auth))
app.use(express.json())

app.get('/', async (request, response) => {
  const page = await greeting(fromNodeHeaders(request.headers))
  if (page) response.send(page)
  else response.redirect('/sign-in')
})
app.get('/sign-in', (_request, response) => {
  response.send(signInPage)
})

app.listen(port, () => console.log(`Express example on http://localhost:${port}`))
