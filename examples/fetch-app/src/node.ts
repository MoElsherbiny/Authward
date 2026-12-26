import { serve } from '@hono/node-server'
import { createApp } from './app.ts'

const port = Number(process.env.PORT ?? 3000)
serve({ fetch: createApp({ port, secret: process.env.AUTH_SECRET }), port, hostname: '127.0.0.1' })
console.log(`Web-standard example on Node at http://localhost:${port}`)
