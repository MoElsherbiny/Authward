import { Hono } from 'hono'
import { type AuthEnv, getAuth } from './auth'
import { homePage, signInPage } from './pages'

const app = new Hono<{ Bindings: AuthEnv }>()

app.all('/api/auth/*', (c) => getAuth(c.env).handler(c.req.raw))

app.get('/', async (c) => {
  const session = await getAuth(c.env).api.getSession({ headers: c.req.raw.headers })
  return session ? c.html(homePage(session.user)) : c.redirect('/sign-in')
})
app.get('/sign-in', (c) => c.html(signInPage))

export default app
