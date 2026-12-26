import { type Auth, createAuth, createScryptHasher, type PasswordHasher } from '@authward/core'
import { type MemoryAdapter, memoryAdapter } from '@authward/memory'
import { suitePlugin } from '@authward/test-utils'

export const BASE = 'http://app.test'
export const PASSWORD = 'correct horse battery'

interface TestOptions {
  readonly secret: string
  readonly baseURL: string
  readonly database: MemoryAdapter
  readonly emailAndPassword: { readonly enabled: true; readonly password: PasswordHasher }
}

/** A real Authward server in memory. */
export function makeServer(): Auth<TestOptions> {
  return createAuth({
    secret: 'k9X2mQ7vL4pR8sT1wY6zA3bC5dE0fG2hJ7nM',
    baseURL: BASE,
    database: memoryAdapter(),
    emailAndPassword: { enabled: true, password: createScryptHasher({ logN: 10 }) },
    plugins: [suitePlugin()],
  })
}

/** A JSON POST to an auth route, with the Origin header a browser adds. */
export function post(path: string, body: unknown, cookie = ''): Request {
  return new Request(`${BASE}/api/auth${path}`, {
    method: 'POST',
    headers: { origin: BASE, 'content-type': 'application/json', cookie },
    body: JSON.stringify(body),
  })
}
