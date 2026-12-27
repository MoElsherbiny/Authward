import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { toNodeHandler } from '@authward/node'
import express from 'express'
import { auth, port } from './auth.ts'

const dist = fileURLToPath(new URL('../dist', import.meta.url))
// Read once, so a request never waits for the disk.
const page = readFileSync(join(dist, 'index.html'), 'utf8')
const app = express()

app.disable('x-powered-by')
app.all('/api/auth/*splat', toNodeHandler(auth))
app.use(express.static(dist, { index: false }))
// Every other page is the Vue app, which picks the screen from the path.
app.get('/*splat', (_request, response) => {
  response.type('html').send(page)
})

app.listen(port, () => console.log(`Vue example on http://localhost:${port}`))
