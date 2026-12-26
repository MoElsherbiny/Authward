import { describe, expect, it } from 'vitest'
import { findSampleProblems } from './samples.mjs'

const reference = {
  api: [{ importPath: '@authward/core', exports: [{ name: 'createAuth' }, { name: 'Auth' }] }],
  endpoints: [{ key: 'getSession' }, {}],
  packageExports: {
    core: ['.', './social-providers', './redis', './package.json'],
    'ui-core': ['.', './styles.css', './tailwind.css', './locales/fr', './package.json'],
  },
}

function file(text) {
  return [{ file: 'docs/x.md', text }]
}

describe('findSampleProblems', () => {
  it('passes samples that import real names and call real endpoints', () => {
    // Arrange
    const text = [
      '```ts',
      "import { createAuth, type Auth as A } from '@authward/core'",
      'await auth.api.getSession({ headers })',
      '```',
    ].join('\n')
    // Act
    const problems = findSampleProblems(file(text), reference)
    // Assert
    expect(problems).toEqual([])
  })

  it('reports a missing export, a missing entry point and an unknown endpoint', () => {
    // Arrange
    const text = [
      '```ts',
      "import { createAuth, makeAuth } from '@authward/core'",
      "import { thing } from '@authward/nope'",
      "import { denoAuth } from 'npm:@authward/core'",
      '```',
      'Then call `auth.api.purgeAll()` from a cron job.',
    ].join('\n')
    // Act
    const problems = findSampleProblems(file(text), reference)
    // Assert
    expect(problems).toEqual([
      'docs/x.md: @authward/core has no export denoAuth',
      'docs/x.md: @authward/core has no export makeAuth',
      'docs/x.md: auth.api has no purgeAll',
      'docs/x.md: no entry point @authward/nope',
    ])
  })

  it('accepts calls to endpoints the same file defines, as in a plugin guide', () => {
    // Arrange
    const text = [
      '```ts',
      "const hello = createEndpoint('/hello', { method: 'GET' }, async () => 'hi')",
      'await auth.api.hello()',
      '```',
    ].join('\n')
    // Act
    const problems = findSampleProblems(file(text), reference)
    // Assert
    expect(problems).toEqual([])
  })

  it('validates inline backtick package subpaths against package.json#exports', () => {
    // Arrange
    const text = [
      'Valid: `@authward/core/social-providers`, `@authward/ui-core/styles.css`, `@authward/ui-core/locales/fr`.',
      'Placeholder ignored: `@authward/plugins/<name>` and `@authward/ui-core/locales/{de,es}`.',
      'Invalid: `@authward/core/passwordless`, `@authward/ui-core/tailwind-preset`, `@authward/nope/sub`.',
    ].join('\n')

    // Act
    const problems = findSampleProblems(file(text), reference)

    // Assert
    expect(problems).toEqual([
      'docs/x.md: no export @authward/core/passwordless',
      'docs/x.md: no export @authward/nope/sub',
      'docs/x.md: no export @authward/ui-core/tailwind-preset',
    ])
  })
})
