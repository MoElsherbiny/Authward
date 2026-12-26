import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    name: 'react-ui',
    environment: 'happy-dom',
    include: ['src/**/*.test.{ts,tsx}', 'test/**/*.test.{ts,tsx}'],
    // Dates in the gallery snapshots read the same on every machine.
    env: { TZ: 'UTC' },
  },
})
