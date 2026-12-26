import { createAuth } from '@authward/core'
import { memoryAdapter } from '@authward/memory'
import { jwt } from '../../src/plugin'
import { BASE } from './harness'

const KEY_MATERIAL = 'k9X2mQ7vL4pR8sT1wY6zA3bC5dE0fG2hJ7nM'

/** An auth instance with client credentials turned on, and the `read` and `write` scopes. */
export function clientAuth(maximumClients = 100) {
  const database = memoryAdapter()
  const auth = createAuth({
    secret: KEY_MATERIAL,
    database,
    baseURL: BASE,
    plugins: [jwt({ clientCredentials: { scopes: ['read', 'write'], maximumClients } })],
  })
  return { auth, database }
}

type Handler = { handler: (request: Request) => Promise<Response> }

/** Posts a form to `/oauth2/token`, with extra headers when given. */
export function tokenRequest(
  auth: Handler,
  form: Record<string, string>,
  headers: Record<string, string> = {},
): Promise<Response> {
  return auth.handler(
    new Request(`${BASE}/api/auth/oauth2/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers },
      body: new URLSearchParams(form).toString(),
    }),
  )
}

/** An HTTP Basic header for a client id and secret. */
export function basic(id: string, secret: string): Record<string, string> {
  return {
    authorization: `Basic ${btoa(`${encodeURIComponent(id)}:${encodeURIComponent(secret)}`)}`,
  }
}
