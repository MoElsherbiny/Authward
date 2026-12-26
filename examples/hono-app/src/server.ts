import { authHandler } from '@authward/hono'
import { serve } from '@hono/node-server'
import { Hono } from 'hono'
import { auth, dashboard, greeting, port, signInPage } from './auth.ts'
import { seedDemo } from './seed.ts'

const app = new Hono()
app.all('/api/auth/*', authHandler(auth))
app.all('/auth-admin', (c) => dashboard.handler(c.req.raw))
app.all('/auth-admin/*', (c) => dashboard.handler(c.req.raw))

app.get('/', async (c) => {
  const page = await greeting(c.req.raw.headers)
  return page ? c.html(page) : c.redirect('/sign-in')
})
app.get('/sign-in', (c) => c.html(signInPage))

if (process.argv.includes('--demo') || process.env.SEED_DEMO === '1') await seedDemo()

serve({ fetch: app.fetch, port, hostname: '127.0.0.1' })
console.log(`Hono example on http://localhost:${port}`)
