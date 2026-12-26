import { describe, expect, it } from 'vitest'
import {
  binProblems,
  CLIENT_DIRECTIVE_ENTRIES,
  clientDirectiveProblems,
  dtsProblems,
  exportEntries,
  loadCondition,
  manifestProblems,
  missingRequiredFiles,
  missingTargets,
  readmeProblems,
  unwantedFiles,
} from './index.mjs'

const good = {
  name: '@authward/example',
  type: 'module',
  sideEffects: false,
  license: 'MIT',
  engines: { node: '>=22.18.0' },
  repository: { type: 'git', url: 'git+https://example.com/x.git', directory: 'packages/example' },
  files: ['dist'],
  exports: {
    '.': { types: './dist/index.d.ts', default: './dist/index.js' },
    './client': { types: './dist/client.d.ts', default: './dist/client.js' },
    './package.json': './package.json',
  },
  dependencies: { zod: '4.6.7', '@authward/core': '0.0.0' },
}

describe('manifestProblems', () => {
  it('passes a complete ESM manifest', () => {
    // Arrange
    const manifest = good

    // Act
    const problems = manifestProblems(manifest)

    // Assert
    expect(problems).toEqual([])
  })

  it('names each gap in a manifest that would install badly', () => {
    // Arrange
    const manifest = {
      name: 'x',
      exports: {
        '.': { import: './dist/index.js', types: './dist/index.d.ts', require: './dist/index.cjs' },
      },
      peerDependencies: { '@authward/core': 'workspace:*' },
    }

    // Act
    const problems = manifestProblems(manifest)

    // Assert
    expect(problems).toEqual([
      'set "type": "module" (the packages are ESM only, see ADR 0003)',
      'say whether it has side effects with "sideEffects"',
      'set "license": "MIT"',
      'set the supported Node.js versions in "engines.node"',
      'set "repository.directory"',
      'list what ships in "files"',
      'export "./package.json"',
      'put "types" first in the "." export',
      `give the "." export a "default" target, or require() can't load it`,
      'drop "require" from ".": the packages are ESM only',
      'peerDependencies.@authward/core still says "workspace:*" after packing',
    ])
  })
})

describe('missingTargets', () => {
  it('lists export targets the tarball left out, once each', () => {
    // Arrange
    const files = ['package/package.json', 'package/dist/index.js', 'package/dist/index.d.ts']

    // Act
    const missing = missingTargets(good, files)

    // Assert
    expect(missing).toEqual(['dist/client.d.ts', 'dist/client.js'])
  })
})

describe('exportEntries and loadCondition', () => {
  it('flattens conditions and picks the one Node.js loads', () => {
    // Arrange
    const angular = {
      exports: {
        '.': { types: './t.d.ts', default: './f.mjs' },
        './package.json': './package.json',
      },
    }

    // Act
    const entries = exportEntries(angular)

    // Assert
    expect(entries).toEqual([
      { subpath: '.', condition: 'types', target: './t.d.ts' },
      { subpath: '.', condition: 'default', target: './f.mjs' },
    ])
    expect(loadCondition(['types', 'default'])).toBe('default')
    expect(loadCondition(['types', 'svelte', 'import'])).toBe('import')
  })
})

describe('unwantedFiles', () => {
  it('flags secrets, tests and local settings', () => {
    // Arrange
    const files = [
      'package/.env',
      'package/key.pem',
      'package/src/a.test.ts',
      'package/src/a.test-d.ts',
      'package/.npmrc',
      'package/dist/a.js',
      'package/.env.example',
    ]

    // Act
    const flagged = unwantedFiles(files)

    // Assert
    expect(flagged).toEqual([
      'package/.env',
      'package/key.pem',
      'package/src/a.test.ts',
      'package/src/a.test-d.ts',
      'package/.npmrc',
      'package/.env.example',
    ])
  })
})

describe('CSS sideEffects and tarball completeness', () => {
  it('rejects sideEffects: false when a CSS file is exported', () => {
    const manifest = {
      ...good,
      exports: { ...good.exports, './tailwind.css': './tailwind.css' },
    }
    expect(manifestProblems(manifest)).toEqual([
      'do not set "sideEffects": false when exporting CSS files',
    ])
  })

  it('requires LICENSE, README.md, and skill/SKILL.md when the package ships a skill', () => {
    expect(missingRequiredFiles(['package/package.json'], { hasSkill: true })).toEqual([
      'missing LICENSE in tarball',
      'missing README.md in tarball',
      'missing skill/SKILL.md in tarball',
    ])
    expect(
      missingRequiredFiles(['package/LICENSE', 'package/README.md', 'package/skill/SKILL.md'], {
        hasSkill: true,
      }),
    ).toEqual([])
  })

  it('flags relative links, unscoped CLI, devDependency @authward/core, and public pre-release banners', () => {
    expect(readmeProblems('See [core](../../docs/api/core.md).')).toHaveLength(1)
    expect(readmeProblems('See [local](./guide.md) and [sub](docs/a.md).')).toEqual([
      'README.md contains 2 relative link(s) that break on npm/JSR',
    ])
    expect(
      readmeProblems(
        'See [docs](https://authward.buildwithsherbo.com/docs), [top](#install), [mail](mailto:contact@buildwithsherbo.com).\n\n```ts\nhandlers[name](ctx)\n```',
      ),
    ).toEqual([])
    expect(readmeProblems('```bash\nnpx authward init\n```')).toHaveLength(1)
    expect(readmeProblems('```bash\nnpx @authward/cli init\n```')).toEqual([])
    expect(
      readmeProblems('```bash\npnpm add -D @authward/devtools @authward/core\n```'),
    ).toHaveLength(1)
    expect(readmeProblems('```bash\nnpm install -D @authward/core\n```')).toHaveLength(1)
    expect(
      readmeProblems('```bash\npnpm add @authward/core && pnpm add -D @authward/devtools\n```'),
    ).toEqual([])

    const preRelease = '> Status: Authward is in beta and not on npm yet.\n'
    expect(readmeProblems(preRelease, { isPublic: false })).toEqual([])
    expect(readmeProblems(preRelease)).toHaveLength(2)
    expect(readmeProblems(preRelease, { isPublic: true })).toHaveLength(2)
  })

  it('checks CLI bin shebang with LF line endings, non-empty .d.ts exports, and use client directives', () => {
    expect(binProblems('#!/usr/bin/env node\nconsole.log(1)\n', './dist/bin.js')).toEqual([])
    expect(binProblems('#!/usr/bin/env node\r\nconsole.log(1)\r\n', './dist/bin.js')).toHaveLength(
      1,
    )
    expect(dtsProblems('export declare const x: number\n', './dist/index.d.ts')).toEqual([])
    expect(dtsProblems('// empty\n', './dist/index.d.ts')).toHaveLength(1)
    expect(CLIENT_DIRECTIVE_ENTRIES['@authward/react-ui']).toEqual(['./dist/index.js'])
    expect(
      clientDirectiveProblems('"use client";\nexport const x = 1\n', './dist/react.js'),
    ).toEqual([])
    expect(
      clientDirectiveProblems("'use client'\nexport const x = 1\n", './dist/index.js'),
    ).toEqual([])
    expect(
      clientDirectiveProblems('import "react";\n"use client";\n', './dist/react.js'),
    ).toHaveLength(1)
  })
})
