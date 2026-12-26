import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    name: 'migrate',
    include: ['src/**/*.test.{ts,tsx}', 'test/**/*.test.{ts,tsx}'],
    // Better Auth hashes use scrypt with N=16384 and r=16, which is slow on a busy machine.
    testTimeout: 30_000,
  },
})
