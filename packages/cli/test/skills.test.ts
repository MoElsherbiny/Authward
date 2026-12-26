import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run } from '../src/run'
import { tempDir } from './helpers'
import { initIo, initProject, installSkill } from './init-helpers'

const DEPS = { dependencies: { '@authward/core': '1.0.0', '@authward/next': '1.0.0' } }

describe('skills add', () => {
  it('copies each installed package skill for every AI tool', async () => {
    // Arrange
    const root = initProject(DEPS)
    installSkill(root, 'core')
    installSkill(root, 'next')
    const io = initIo(root)

    // Act
    const code = await run(['skills', 'add'], io)

    // Assert
    expect(code).toBe(0)
    for (const tool of ['.claude', '.agents']) {
      expect(existsSync(join(root, tool, 'skills/authward-core/SKILL.md'))).toBe(true)
      expect(existsSync(join(root, tool, 'skills/authward-next/references/api.md'))).toBe(true)
    }
  })

  it('adds only the folder of the tool you name', async () => {
    // Arrange
    const root = initProject(DEPS)
    installSkill(root, 'core')
    const io = initIo(root)

    // Act
    await run(['skills', 'add', '--agent', 'claude'], io)

    // Assert
    expect(existsSync(join(root, '.claude/skills/authward-core'))).toBe(true)
    expect(existsSync(join(root, '.agents'))).toBe(false)
  })

  it('skips a skill that claims another name', async () => {
    // Arrange
    const root = initProject(DEPS)
    installSkill(root, 'core', 'something-else')
    const io = initIo(root)

    // Act
    await run(['skills', 'add'], io)

    // Assert
    expect(existsSync(join(root, '.claude/skills/authward-core'))).toBe(false)
    expect(io.lines.join('\n')).toMatch(/No skill found for @authward\/core/)
  })

  it('never follows a linked skill file out of the package', async (ctx) => {
    // Arrange
    const root = initProject(DEPS)
    const pkg = installSkill(root, 'core')
    const secret = join(tempDir(), 'secret.md')
    writeFileSync(secret, 'private')
    try {
      symlinkSync(secret, join(pkg, 'skill/references/leak.md'))
    } catch (error) {
      if (process.platform === 'win32' && (error as NodeJS.ErrnoException).code === 'EPERM') {
        ctx.skip()
      }
      throw error
    }
    const io = initIo(root)

    // Act
    await run(['skills', 'add'], io)

    // Assert
    expect(existsSync(join(root, '.claude/skills/authward-core/references/api.md'))).toBe(true)
    expect(existsSync(join(root, '.claude/skills/authward-core/references/leak.md'))).toBe(false)
  })

  it('refuses to write through a linked .claude folder', async () => {
    // Arrange
    const root = initProject(DEPS)
    installSkill(root, 'core')
    const elsewhere = tempDir()
    symlinkSync(elsewhere, join(root, '.claude'), process.platform === 'win32' ? 'junction' : 'dir')
    const io = initIo(root)

    // Act
    const code = await run(['skills', 'add', '--agent', 'claude'], io)

    // Assert
    expect(code).toBe(1)
    expect(io.errors.join('\n')).toMatch(/is a link/)
    expect(existsSync(join(elsewhere, 'skills'))).toBe(false)
  })

  it('keeps an edited skill unless you pass --overwrite', async () => {
    // Arrange
    const root = initProject(DEPS)
    installSkill(root, 'core')
    const file = join(root, '.claude/skills/authward-core/SKILL.md')
    mkdirSync(join(root, '.claude/skills/authward-core'), { recursive: true })
    writeFileSync(file, 'mine')
    const io = initIo(root)

    // Act
    await run(['skills', 'add', '--agent', 'claude'], io)
    const kept = readFileSync(file, 'utf8')
    await run(['skills', 'add', '--agent', 'claude', '--overwrite'], io)

    // Assert
    expect(kept).toBe('mine')
    expect(readFileSync(file, 'utf8')).toContain('name: authward-core')
  })

  it('says to run init first when no Authward package is installed', async () => {
    // Arrange
    const io = initIo(initProject())

    // Act
    const code = await run(['skills', 'add'], io)

    // Assert
    expect(code).toBe(1)
    expect(io.errors.join('\n')).toContain('npx @authward/cli init')
  })

  it('rejects unused --yes on skills add', async () => {
    const io = initIo(initProject(DEPS))
    const code = await run(['skills', 'add', '--yes'], io)
    expect(code).toBe(1)
    expect(io.errors[0]).toContain('`skills` has no --yes option')
  })
})
