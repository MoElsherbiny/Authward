import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    name: 'ui-core',
    // Read tailwind.css as written, so a test can check it matches the exported text.
    css: { include: [/tailwind\.css/] },
    include: ['src/**/*.test.{ts,tsx}', 'test/**/*.test.{ts,tsx}'],
  },
})
