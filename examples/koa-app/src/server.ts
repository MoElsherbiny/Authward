import { type AuthState, authMiddleware } from '@authward/koa'
import Koa from 'koa'
import { auth, greeting, port, signInPage } from './auth.ts'

const app = new Koa<AuthState>()

// Serves /api/auth/* and passes every other path on.
app.use(authMiddleware(auth))

app.use(async (ctx) => {
  if (ctx.path === '/sign-in') {
    ctx.type = 'html'
    ctx.body = signInPage
    return
  }
  if (ctx.path !== '/') return
  const headers = new Headers()
  for (const [name, value] of Object.entries(ctx.headers)) {
    if (typeof value === 'string') headers.set(name, value)
  }
  const page = await greeting(headers)
  if (!page) return ctx.redirect('/sign-in')
  ctx.type = 'html'
  ctx.body = page
})

app.listen(port, '127.0.0.1', () => console.log(`Koa example on http://localhost:${port}`))
