import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { findNodeOnly, findNodeOnlyInSvelte, isNodeModule } from './index.mjs'

describe('isNodeModule', () => {
  it.each(['node:fs', 'fs', 'fs/promises', 'crypto', 'node:http'])('flags %s', (specifier) => {
    expect(isNodeModule(specifier)).toBe(true)
  })

  it.each(['@authward/core', 'zod', 'jose', 'fsevents-free'])('allows %s', (specifier) => {
    expect(isNodeModule(specifier)).toBe(false)
  })
})

describe('findNodeOnly', () => {
  it('finds static, dynamic and require imports of Node modules', () => {
    // Arrange
    const source = [
      'import { readFile } from "node:fs/promises"',
      "export * from 'crypto'",
      'const os = await import("node:os")',
      "const path = require('path')",
    ].join('\n')

    // Act
    const found = findNodeOnly(source)

    // Assert
    expect(found.map((item) => item.what)).toEqual([
      'import "node:fs/promises"',
      'import "crypto"',
      'import "node:os"',
      'global require',
      'import "path"',
    ])
    expect(found.map((item) => item.line)).toEqual([1, 2, 3, 4, 4])
  })

  it('finds Node globals', () => {
    // Arrange
    const source = 'const a = Buffer.from(x)\nconst b = process.env.SECRET\nconst c = __dirname'

    // Act
    const found = findNodeOnly(source)

    // Assert
    expect(found.map((item) => item.what)).toEqual([
      'global Buffer',
      'global process',
      'global __dirname',
    ])
  })

  it('ignores comments, strings, property names and typeof guards', () => {
    // Arrange
    const source = [
      '// Buffer.from and require("node:fs") in a comment',
      '/** admin({ ids: [process.env.OWNER_ID] }) */',
      'const text = "import fs from \'node:fs\'"',
      'const options = { process: true, module: 1 }',
      'event.process(); a?.Buffer',
      "if (typeof process !== 'undefined') {}",
    ].join('\n')

    // Act
    const found = findNodeOnly(source)

    // Assert
    expect(found).toEqual([])
  })

  it('catches the Electron entry, which is Node-only on purpose', () => {
    // Arrange
    const source = readFileSync(
      new URL('../../packages/desktop/dist/electron.js', import.meta.url),
      'utf8',
    )

    // Act
    const found = findNodeOnly(source)

    // Assert
    expect(found.some((item) => item.what === 'import "node:http"')).toBe(true)
  })
})

describe('findNodeOnlyInSvelte', () => {
  it('reads a script whose end tag has a space, as browsers do', () => {
    const source = "<script>\nimport { readFileSync } from 'node:fs'\n</script >\n<p>Hi</p>"
    expect(findNodeOnlyInSvelte(source)).toEqual([{ line: 2, what: 'import "node:fs"' }])
  })

  it('scans script blocks with accurate line numbers and ignores markup prose', () => {
    // Arrange
    const source = [
      '<script lang="ts">',
      "import { readFileSync } from 'node:fs'",
      'const secret = process.env.SECRET',
      '</script>',
      '<p>This process does not require any module or Buffer.</p>',
    ].join('\n')

    // Act
    const found = findNodeOnlyInSvelte(source)

    // Assert
    expect(found).toEqual([
      { line: 2, what: 'import "node:fs"' },
      { line: 3, what: 'global process' },
    ])
  })
})
