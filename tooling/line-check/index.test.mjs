import { describe, expect, it } from 'vitest'
import { countLines, findOversizedFiles, isChecked, MAX_LINES } from './index.mjs'

describe('countLines', () => {
  it('returns 0 for an empty file', () => {
    expect(countLines('')).toBe(0)
  })

  it('does not count the trailing newline as a line', () => {
    expect(countLines('a\nb\n')).toBe(2)
  })

  it('counts a last line that has no newline', () => {
    expect(countLines('a\nb')).toBe(2)
  })

  it('treats Windows line endings like Unix ones', () => {
    expect(countLines('a\r\nb\r\n')).toBe(2)
  })
})

describe('isChecked', () => {
  it.each(['packages/core/src/index.ts', 'apps/site/page.tsx', 'tooling/x.mjs', 'ui/button.vue'])(
    'checks source file %s',
    (path) => {
      expect(isChecked(path)).toBe(true)
    },
  )

  it.each([
    'node_modules/zod/index.ts',
    'packages/core/dist/index.js',
    'packages/core/coverage/x.js',
    'packages/prisma/test/generated/serial/models/User.ts',
    'packages/cli/test/fixtures/generated/schema.ts',
    'examples/express-prisma-app/src/generated/prisma/models/User.ts',
    'README.md',
    'pnpm-lock.yaml',
    'package.json',
  ])('skips %s', (path) => {
    expect(isChecked(path)).toBe(false)
  })
})

describe('findOversizedFiles', () => {
  const fileOf = (lines) => `${'x\n'.repeat(lines)}`

  it('passes a file at exactly the limit', () => {
    // Arrange
    const files = { 'a.ts': fileOf(MAX_LINES) }

    // Act
    const result = findOversizedFiles(Object.keys(files), (path) => files[path])

    // Assert
    expect(result).toEqual([])
  })

  it('reports files over the limit, longest first, and ignores skipped paths', () => {
    // Arrange
    const files = {
      'a.ts': fileOf(MAX_LINES + 1),
      'b.ts': fileOf(MAX_LINES + 9),
      'node_modules/c.ts': fileOf(900),
      'notes.md': fileOf(900),
    }

    // Act
    const result = findOversizedFiles(Object.keys(files), (path) => files[path])

    // Assert
    expect(result).toEqual([
      { path: 'b.ts', lines: MAX_LINES + 9 },
      { path: 'a.ts', lines: MAX_LINES + 1 },
    ])
  })

  it('accepts a custom limit', () => {
    const result = findOversizedFiles(['a.ts'], () => fileOf(3), 2)
    expect(result).toEqual([{ path: 'a.ts', lines: 3 }])
  })
})
