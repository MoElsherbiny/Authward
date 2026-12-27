import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, onTestFinished } from 'vitest'
import { exportFile, gzipSize, moduleGraph, overBudget, relativeImports } from './index.mjs'

describe('relativeImports', () => {
  it('finds static, side-effect and dynamic imports of built files', () => {
    // Arrange
    const source = [
      "import { a } from './a.js'",
      "import './b.mjs'",
      "const c = await import('../c.js')",
      "import Form from './Form.svelte'",
      "import react from 'react'",
      "* import type { auth } from './auth'",
    ].join('\n')

    // Act
    const found = relativeImports(source, 'dist/x/index.js')

    // Assert
    expect(found).toEqual(['dist/x/a.js', 'dist/x/b.mjs', 'dist/c.js', 'dist/x/Form.svelte'])
  })
})

describe('moduleGraph and gzipSize', () => {
  const files = {
    'dist/index.js': "import './chunk.js'\nimport 'react'\nexport const a = 1",
    'dist/chunk.js': "import './index.js'\nexport const b = 'chunk'",
  }
  const read = (path) => files[path]

  it('follows relative imports once each and skips bare ones', () => {
    // Act
    const graph = moduleGraph('dist/index.js', read)

    // Assert
    expect(graph).toEqual(['dist/index.js', 'dist/chunk.js'])
  })

  it('measures the gzip size of the whole graph', () => {
    // Act
    const size = gzipSize('dist/index.js', read)

    // Assert
    expect(size).toBeGreaterThan(20)
    expect(size).toBeLessThan(200)
  })
})

describe('exportFile', () => {
  it('finds the built file behind an export and ignores CSS and missing files', () => {
    // Arrange
    const dir = mkdtempSync(join(tmpdir(), 'size-check-'))
    onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
    mkdirSync(join(dir, 'dist'))
    writeFileSync(join(dir, 'dist', 'index.js'), 'export {}')
    const exports = {
      '.': { import: './dist/index.js' },
      './gone': './dist/gone.js',
      './style.css': './dist/style.css',
    }
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ exports }))

    // Act / Assert
    expect(exportFile(dir, '.')).toBe(join(dir, 'dist', 'index.js'))
    expect(exportFile(dir, './gone')).toBeUndefined()
    expect(exportFile(dir, './style.css')).toBeUndefined()
  })
})

describe('overBudget', () => {
  it('reports entries over budget and entries not built', () => {
    // Act
    const problems = overBudget({ a: 100, b: 600 }, { a: 512, b: 512, c: 512 })

    // Assert
    expect(problems).toEqual(['b: 600 B gzip, budget 512 B', 'c: not built, run pnpm build first'])
  })
})
