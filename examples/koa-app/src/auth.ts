import { randomBytes } from 'node:crypto'
import { createAuth } from '@authward/core'
import { memoryAdapter } from '@authward/memory'

const port = Number(process.env.PORT ?? 3000)
export const baseURL = `http://localhost:${port}`

/**
 * The Authward instance. The memory adapter keeps this example free of setup.
 * Use a real adapter, such as `@authward/drizzle`, in an app.
 */
export const auth = createAuth({
  // Set AUTH_SECRET in a real app. A random one means sessions end on restart.
  secret: process.env.AUTH_SECRET ?? randomBytes(32).toString('base64url'),
  baseURL,
  database: memoryAdapter(),
  emailAndPassword: { enabled: true },
})

/** The protected page: the signed-in user's name, or `null` to send them to sign in. */
export async function greeting(headers: Headers): Promise<string | null> {
  const session = await auth.api.getSession({ headers })
  return session ? `<h1>Hello ${escapeHtml(session.user.name)}</h1>` : null
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
}

export const signInPage = '<h1>Sign in</h1>'
export { port }
