import type { PasswordHasher } from '@authward/core'

const MARK = 'test-only:'

/**
 * A password hasher that does not hash, so a test that signs up a hundred users is not slowed
 * down by scrypt on purpose. Only for tests: it stores passwords as they are.
 * @example
 * createAuth({ emailAndPassword: { enabled: true, password: plainTextHasher } })
 */
export const plainTextHasher: PasswordHasher = {
  hash: async (password) => `${MARK}${password}`,
  verify: async ({ hash, password }) => hash === `${MARK}${password}`,
}
