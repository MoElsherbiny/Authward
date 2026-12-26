import { randomBytes, scryptSync } from 'node:crypto'
import { createAuth, createScryptHasher } from '@authward/core'
import { memoryAdapter } from '@authward/memory'
import { type FirebaseHashConfig, legacyPasswords } from '../src'

const BASE = 'http://app.test'

/** An auth instance that accepts imported password hashes. */
export function migrateAuth(firebase?: FirebaseHashConfig) {
  return createAuth({
    secret: 'k9X2mQ7vL4pR8sT1wY6zA3bC5dE0fG2hJ7nM',
    database: memoryAdapter(),
    baseURL: BASE,
    emailAndPassword: {
      enabled: true,
      password: legacyPasswords({
        current: createScryptHasher({ logN: 10 }),
        ...(firebase ? { firebase } : {}),
      }),
    },
  })
}

/** Signs in through the HTTP handler and returns the status code. */
export async function signIn(
  auth: ReturnType<typeof migrateAuth>,
  email: string,
  password: string,
): Promise<number> {
  const response = await auth.handler(
    new Request(`${BASE}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: BASE },
      body: JSON.stringify({ email, password }),
    }),
  )
  return response.status
}

/** The stored password hash of a user. */
export async function storedHash(
  auth: ReturnType<typeof migrateAuth>,
  userId: string,
): Promise<string> {
  const context = await auth.$context
  const account = await context.store.findOne<{ passwordHash: string }>('account', [
    { field: 'userId', value: userId },
    { field: 'providerId', value: 'credential' },
  ])
  return account?.passwordHash ?? ''
}

/** A hash made the way @better-auth/utils makes one, with Node's own scrypt. */
export function betterAuthHash(password: string): string {
  const salt = randomBytes(16).toString('hex')
  const key = scryptSync(password.normalize('NFKC'), salt, 64, {
    N: 16_384,
    r: 16,
    p: 1,
    maxmem: 64 * 1024 * 1024,
  })
  return `${salt}:${key.toString('hex')}`
}
