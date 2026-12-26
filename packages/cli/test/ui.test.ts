import { cpSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run } from '../src/run'
import { fakeIo, tempDir } from './helpers'

const SOURCE = join(import.meta.dirname, '../../react-ui/src')

/** A project with @authward/react-ui installed, as npm would lay it out. */
function project(): string {
  const root = tempDir()
  const pkg = join(root, 'node_modules/@authward/react-ui')
  mkdirSync(pkg, { recursive: true })
  writeFileSync(
    join(pkg, 'package.json'),
    JSON.stringify({ name: '@authward/react-ui', version: '1.2.3' }),
  )
  cpSync(SOURCE, join(pkg, 'src'), { recursive: true })
  writeFileSync(join(root, 'package.json'), '{}')
  return root
}

function ioIn(cwd: string, answer = true): ReturnType<typeof fakeIo> {
  return { ...fakeIo(answer), cwd }
}

function relativeImports(text: string): string[] {
  return [...text.matchAll(/from '(\.{1,2}\/[^']+)'/g)].map((m) => m[1] as string)
}

describe('ui', () => {
  it('lists the screens that can be copied', async () => {
    // Arrange
    const io = ioIn(project())

    // Act
    const code = await run(['ui', 'list'], io)

    // Assert
    expect(code).toBe(0)
    expect(io.lines[0]).toContain('two-factor, two-factor-setup, user-button')
    expect(io.lines[0]).toContain('auth-page')
    expect(io.lines[0]).not.toContain('sign-in-options')
  })

  it('copies auth-page with its sub-pages and omits invalid package versions from install hints', async () => {
    // Arrange
    const root = project()
    writeFileSync(
      join(root, 'node_modules/@authward/react-ui/package.json'),
      JSON.stringify({ name: '@authward/react-ui' }),
    )
    const io = ioIn(root)

    // Act
    const code = await run(['ui', 'add', 'auth-page', '--yes'], io)

    // Assert
    const dir = join(root, 'components/authward')
    expect(code).toBe(0)
    expect(existsSync(join(dir, 'pages/auth-page.tsx'))).toBe(true)
    expect(existsSync(join(dir, 'pages/account-page.tsx'))).toBe(true)
    expect(existsSync(join(dir, 'pages/organization-page.tsx'))).toBe(true)
    expect(io.lines.join('\n')).toContain('@authward/ui-core')
    expect(io.lines.join('\n')).not.toContain('@authward/ui-core@unknown')
  })

  it('copies a screen with every file it imports, marked as the app’s own', async () => {
    // Arrange
    const root = project()
    const io = ioIn(root)

    // Act
    const code = await run(['ui', 'add', 'sign-in', '--yes'], io)

    // Assert
    const dir = join(root, 'components/authward')
    const screen = readFileSync(join(dir, 'forms/sign-in.tsx'), 'utf8')
    expect(code).toBe(0)
    expect(screen.startsWith("'use client'\n// Copied from @authward/react-ui 1.2.3.")).toBe(true)
    for (const file of ['context.tsx', 'provider.tsx', 'primitives.tsx', 'use-flow.ts']) {
      expect(existsSync(join(dir, file))).toBe(true)
    }
    expect(existsSync(join(dir, 'forms/sign-up.tsx'))).toBe(false)
    expect(io.lines[0]).toMatch(/^Copied \d+ files into components\/authward\.$/)
  })

  it('leaves no import pointing at a file that was not copied', async () => {
    // Arrange
    const root = project()

    // Act
    await run(['ui', 'add', 'all', '-y', '--dir', 'src/auth'], ioIn(root))

    // Assert
    const dir = join(root, 'src/auth')
    for (const file of ['forms/members.tsx', 'forms/api-keys.tsx', 'org-parts.tsx']) {
      const text = readFileSync(join(dir, file), 'utf8')
      for (const spec of relativeImports(text)) {
        const base = join(dirname(join(dir, file)), spec)
        expect(existsSync(`${base}.tsx`) || existsSync(`${base}.ts`)).toBe(true)
      }
    }
  })

  it('asks first, and copies nothing on no', async () => {
    // Arrange
    const root = project()
    const io = ioIn(root, false)

    // Act
    const code = await run(['ui', 'add', 'sign-up'], io)

    // Assert
    expect(code).toBe(1)
    expect(io.asked[0]).toMatch(/^Copy \d+ files into components\/authward\?$/)
    expect(existsSync(join(root, 'components'))).toBe(false)
  })

  it('keeps files the app already changed unless --overwrite', async () => {
    // Arrange
    const root = project()
    const mine = join(root, 'components/authward/context.tsx')
    mkdirSync(dirname(mine), { recursive: true })
    writeFileSync(mine, 'my own context')
    const io = ioIn(root)

    // Act
    await run(['ui', 'add', 'password', '-y'], io)
    const kept = readFileSync(mine, 'utf8')
    await run(['ui', 'add', 'password', '-y', '--overwrite'], io)

    // Assert
    expect(kept).toBe('my own context')
    expect(io.lines[1]).toContain('Kept your own context.tsx')
    expect(readFileSync(mine, 'utf8')).toContain('Copied from @authward/react-ui')
  })

  it('refuses a folder outside the project and a link inside it', async () => {
    // Arrange
    const root = project()
    const outside = tempDir()
    const dirLink = join(root, 'components/authward')
    mkdirSync(dirname(dirLink), { recursive: true })
    symlinkSync(outside, dirLink, process.platform === 'win32' ? 'junction' : 'dir')
    const io = ioIn(root)

    // Act
    const up = await run(['ui', 'add', 'sign-in', '-y', '--dir', '../escape'], io)
    const absolute = await run(['ui', 'add', 'sign-in', '-y', '--dir', outside], io)
    const linked = await run(['ui', 'add', 'sign-in', '-y', '--overwrite'], io)

    // Assert
    expect([up, absolute, linked]).toEqual([1, 1, 1])
    expect(io.errors.slice(0, 2)).toEqual([
      'Use a --dir inside your project.',
      'Use a --dir inside your project.',
    ])
    expect(io.errors[2]).toContain('is a link, so it was left alone.')
    expect(existsSync(join(outside, 'context.tsx'))).toBe(false)
  })

  it('refuses to write through a linked parent directory', async () => {
    // Arrange
    const root = project()
    const outside = tempDir()
    symlinkSync(
      outside,
      join(root, 'components'),
      process.platform === 'win32' ? 'junction' : 'dir',
    )
    const io = ioIn(root)

    // Act
    const code = await run(['ui', 'add', 'sign-in', '-y'], io)

    // Assert
    expect(code).toBe(1)
    expect(io.errors[0]).toContain('is a link, so it was left alone.')
    expect(existsSync(join(outside, 'authward'))).toBe(false)
  })

  it('refuses unknown screens, path tricks and a missing action', async () => {
    // Arrange
    const io = ioIn(project())

    // Act
    const unknown = await run(['ui', 'add', 'billing', '-y'], io)
    const trick = await run(['ui', 'add', '../context', '-y'], io)
    const bare = await run(['ui', 'add'], io)

    // Assert
    expect([unknown, trick, bare]).toEqual([1, 1, 1])
    expect(io.errors[0]).toMatch(/^Unknown screen "billing"\. Choose from: account, /)
    expect(io.errors[1]).toContain('Unknown screen "../context"')
    expect(io.errors[2]).toContain('authward ui add sign-in')
  })

  it('says how to install the screens when they are missing', async () => {
    // Arrange
    const root = tempDir()
    writeFileSync(join(root, 'package.json'), '{}')
    const io = ioIn(root)

    // Act
    const code = await run(['ui', 'list'], io)

    // Assert
    expect(code).toBe(1)
    expect(io.errors[0]).toContain('npm install @authward/react-ui')
  })
})
