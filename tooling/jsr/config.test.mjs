import { describe, expect, it } from 'vitest'
import { jsrConfig, sameJson, sourceOf } from './config.mjs'

describe('sourceOf', () => {
  it('maps a built file to its TypeScript source', () => {
    expect(sourceOf('./dist/social-providers/index.js')).toBe('./src/social-providers/index.ts')
  })
})

describe('jsrConfig', () => {
  const pkg = {
    name: '@authward/core',
    version: '0.0.0',
    license: 'MIT',
    exports: {
      '.': { types: './dist/index.d.ts', import: './dist/index.js' },
      './styles.css': './dist/styles.css',
      './package.json': './package.json',
    },
  }

  it('points every JavaScript export at its source, includes LICENSE, and keeps tests out', () => {
    // Arrange
    const exists = (path) => path === './src/index.ts'

    // Act
    const config = jsrConfig(pkg, exists)

    // Assert
    expect(config?.exports).toEqual({ '.': './src/index.ts' })
    expect(config?.publish.include).toEqual(['src/**', 'README.md', 'LICENSE'])
    expect(config?.publish.exclude).toContain('src/**/*.test.ts')
    expect(config?.publish.exclude).toContain('src/**/*.test-d.ts')
    expect(config?.publish.exclude).toContain('src/**/*.test-d.tsx')
  })

  it('skips non-JS/TS CSS exports that JSR does not support', () => {
    // Arrange
    const uiCore = {
      name: '@authward/ui-core',
      version: '0.0.0',
      license: 'MIT',
      exports: {
        '.': { types: './dist/index.d.ts', import: './dist/index.js' },
        './styles.css': './dist/styles.css',
        './tailwind.css': './tailwind.css',
        './package.json': './package.json',
      },
    }
    const exists = (path) => path === './src/index.ts' || path === './tailwind.css'

    // Act
    const config = jsrConfig(uiCore, exists)

    // Assert
    expect(config?.exports).toEqual({
      '.': './src/index.ts',
    })
    expect(config?.publish.include).toEqual(['src/**', 'README.md', 'LICENSE'])
  })

  it('gives no config when a source file is missing', () => {
    // Arrange
    const exists = () => false

    // Act
    const config = jsrConfig(pkg, exists)

    // Assert
    expect(config).toBeNull()
  })
})

describe('sameJson', () => {
  it('ignores key order', () => {
    expect(sameJson({ a: 1, b: [1, { c: 2, d: 3 }] }, { b: [1, { d: 3, c: 2 }], a: 1 })).toBe(true)
  })
})
