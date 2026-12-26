import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { HELP } from '../src/command-spec'
import { createSecret } from '../src/commands/secret'
import { run } from '../src/run'
import { fakeIo } from './helpers'

describe('run', () => {
  it('prints help with no command', async () => {
    // Arrange
    const io = fakeIo()

    // Act
    const code = await run([], io)

    // Assert
    expect(code).toBe(0)
    expect(io.lines).toEqual([HELP])
  })

  it('rejects an unknown command and an unknown flag', async () => {
    // Arrange
    const io = fakeIo()

    // Act
    const unknown = await run(['deploy'], io)
    const badFlag = await run(['generate', '--nope'], io)

    // Assert
    expect([unknown, badFlag]).toEqual([1, 1])
    expect(io.errors[0]).toContain('Unknown command "deploy"')
    expect(io.errors[1]).toContain("Unknown option '--nope'")
  })

  it('prints the version from its package.json', async () => {
    // Arrange
    const io = fakeIo()

    // Act
    const codes = [await run(['--version'], io), await run(['-v'], io)]

    // Assert
    const { version } = JSON.parse(
      readFileSync(join(import.meta.dirname, '../package.json'), 'utf8'),
    ) as { version: string }
    expect(codes).toEqual([0, 0])
    expect(io.lines).toEqual([version, version])
  })

  it('shows only the options one command takes', async () => {
    // Arrange
    const io = fakeIo()

    // Act
    await run(['migrate', '--help'], io)
    await run(['help', 'generate'], io)

    // Assert
    expect(io.lines[0]).toContain('Usage: npx @authward/cli migrate')
    expect(io.lines[0]).toContain('--config')
    expect(io.lines[0]).not.toContain('--output')
    expect(io.lines[1]).toContain('--output')
  })

  it('refuses an option that belongs to another command', async () => {
    // Arrange
    const io = fakeIo()

    // Act
    const code = await run(['migrate', '--output', 'x.sql'], io)

    // Assert
    expect(code).toBe(1)
    expect(io.errors[0]).toContain('`migrate` has no --output option. It belongs to generate')
  })

  it('prints a new secret each time', async () => {
    // Arrange
    const io = fakeIo()

    // Act
    await run(['secret'], io)

    // Assert
    expect(io.lines[0]).toMatch(/^AUTH_SECRET=[\w-]{43}$/)
    expect(createSecret()).not.toBe(createSecret())
  })
})
