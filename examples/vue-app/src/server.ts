import { fileURLToPath } from 'node:url'
import { toNodeHandler } from '@authward/node'
import express from 'express'
import { auth, port } from './auth.ts'

const dist = fileURLToPath(new URL('../dist', import.meta.url))
const app = express()

app.disable('x-powered-by')
app.all('/api/auth/*splat', toNodeHandler(auth))
app.use(express.static(dist, { index: false }))
// Every other page is the Vue app, which picks the screen from the path.
app.get('/*splat', (_request, response) => {
  response.sendFile('index.html', { root: dist })
})

app.listen(port, () => console.log(`Vue example on http://localhost:${port}`))
