import { defineConfig } from 'vitest/config'

export default defineConfig({
  // The screens are tested through react-native-web, which draws the same components as
  // DOM elements with their accessibility props as ARIA attributes.
  resolve: { alias: { 'react-native': 'react-native-web' } },
  test: {
    name: 'native-ui',
    environment: 'happy-dom',
    include: ['src/**/*.test.{ts,tsx}', 'test/**/*.test.{ts,tsx}'],
  },
})
