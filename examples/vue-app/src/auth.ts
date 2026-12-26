import { randomBytes } from 'node:crypto'
import { createAuth } from '@authward/core'
import { memoryAdapter } from '@authward/memory'

const port = Number(process.env.PORT ?? 3000)

/**
 * The Authward instance. The memory adapter keeps this example free of setup.
 * Use a real adapter, such as `@authward/drizzle`, in an app.
 */
export const auth = createAuth({
  // Set AUTH_SECRET in a real app. A random one means sessions end on restart.
  secret: process.env.AUTH_SECRET ?? randomBytes(32).toString('base64url'),
  baseURL: process.env.AUTH_URL ?? `http://localhost:${port}`,
  // Vite's dev server runs on its own port and sends auth requests on to this server.
  trustedOrigins: ['http://localhost:5173'],
  database: memoryAdapter(),
  emailAndPassword: { enabled: true },
})

export { port }
