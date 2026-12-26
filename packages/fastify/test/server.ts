import { type Auth, createAuth, createScryptHasher, type PasswordHasher } from '@authward/core'
import { type MemoryAdapter, memoryAdapter } from '@authward/memory'
import { suitePlugin } from '@authward/test-utils'

export const BASE = 'http://app.test'
export const PASSWORD = 'correct horse battery'

interface TestOptions {
  readonly secret: string
  readonly baseURL: string
  readonly basePath?: string
  readonly database: MemoryAdapter
  readonly emailAndPassword: { readonly enabled: true; readonly password: PasswordHasher }
}

/** A real Authward server in memory. */
export function makeServer(basePath = '/api/auth'): Auth<TestOptions> {
  return createAuth({
    basePath,
    secret: 'k9X2mQ7vL4pR8sT1wY6zA3bC5dE0fG2hJ7nM',
    baseURL: BASE,
    database: memoryAdapter(),
    emailAndPassword: { enabled: true, password: createScryptHasher({ logN: 10 }) },
    plugins: [suitePlugin()],
  })
}
