import { defineConfig } from 'vitest/config'

export default defineConfig({
  // Solid ships a server build under the `node` condition; the tests need the browser one.
  resolve: { conditions: ['browser', 'development'] },
  ssr: { resolve: { conditions: ['browser', 'development'] } },
  test: {
    name: 'solid-ui',
    environment: 'happy-dom',
    include: ['src/**/*.test.{ts,tsx}', 'test/**/*.test.{ts,tsx}'],
    server: { deps: { inline: [/solid-js/, /@solidjs/] } },
  },
})
