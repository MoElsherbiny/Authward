import { readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const critical = new Set(['core', 'jwt', 'passkey', 'saml'])
const packages = readdirSync(fileURLToPath(new URL('./packages/', import.meta.url)), {
  withFileTypes: true,
}).filter((dir) => dir.isDirectory())
const floors = Object.fromEntries(
  packages.map(({ name }) => {
    const minimum = critical.has(name) ? 90 : 80
    return [
      `packages/${name}/src/**/*.{ts,tsx,svelte}`,
      { lines: minimum, functions: minimum, branches: minimum, statements: minimum },
    ]
  }),
)

/**
 * Root Vitest config. Runs every workspace package as a project and
 * enforces the coverage floors.
 */
export default defineConfig({
  test: {
    projects: ['packages/*', 'tooling/*'],
    testTimeout: 15_000,
    // CircleCI reads JUnit files for test results and to split tests by timing.
    reporters: process.env.CIRCLECI
      ? [
          'default',
          ['junit', { outputFile: 'reports/junit/vitest.xml', addFileAttribute: true }],
          ['json', { outputFile: 'reports/execution.json' }],
        ]
      : ['default'],
    coverage: {
      provider: 'v8',
      // .tsx and .svelte count too, so React, React Native and Svelte UI packages are measured.
      include: [
        'packages/*/src/**/*.{ts,tsx,svelte}',
        'packages/angular-ui/dist/fesm2022/*.mjs',
        'packages/test-utils/dist/**/*.js',
      ],
      exclude: ['**/*.test.{ts,tsx}', '**/*.test-d.{ts,tsx}'],
      thresholds: {
        lines: 80,
        functions: 80,
        branches: 80,
        statements: 80,
        ...floors,
      },
    },
  },
})
