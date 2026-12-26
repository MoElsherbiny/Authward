import { defineConfig } from 'vitest/config'

// Latency budgets run on their own (pnpm --filter @authward/core bench), never inside
// pnpm test, so a busy machine can't make the normal test run flaky.
export default defineConfig({
  test: { name: 'core-latency', include: ['bench/**/*.test.ts'], testTimeout: 60_000 },
})
