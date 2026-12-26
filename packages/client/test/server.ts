import { type Auth, createAuth, createScryptHasher, type PasswordHasher } from '@authward/core'
import { type MemoryAdapter, memoryAdapter } from '@authward/memory'

export const BASE = 'http://app.test'
export const PASSWORD = 'correct horse battery'
const SECRET = 'k9X2mQ7vL4pR8sT1wY6zA3bC5dE0fG2hJ7nM'

interface TestOptions {
  readonly secret: string
  readonly baseURL: string
  readonly database: MemoryAdapter
  readonly emailAndPassword: { readonly enabled: true; readonly password: PasswordHasher }
}

/** A real Authward server in memory. Cheap scrypt settings keep tests fast. */
export function makeServer(): Auth<TestOptions> {
  return createAuth({
    secret: SECRET,
    baseURL: BASE,
    database: memoryAdapter(),
    emailAndPassword: { enabled: true, password: createScryptHasher({ logN: 10 }) },
  })
}

export type TestAuth = Auth<TestOptions>

/**
 * A `fetch` that sends requests to the server in memory and keeps cookies like a
 * browser would, with the Origin header browsers add to POST requests.
 */
export function browserFetch(auth: TestAuth): typeof fetch {
  const jar = new Map<string, string>()
  return async (input, init) => {
    const headers = new Headers(init?.headers)
    if (jar.size > 0) headers.set('cookie', [...jar].map(([k, v]) => `${k}=${v}`).join('; '))
    if (init?.method === 'POST') headers.set('origin', BASE)
    const response = await auth.handler(new Request(String(input), { ...init, headers }))
    for (const line of response.headers.getSetCookie()) {
      const [pair = ''] = line.split(';')
      const [name = '', value = ''] = pair.split('=')
      if (/max-age=0/i.test(line) || value === '') jar.delete(name)
      else jar.set(name, value)
    }
    return response
  }
}
