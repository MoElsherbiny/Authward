import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run } from '../src/run'
import { initIo, initProject, installSkill } from './init-helpers'

describe('init with questions', () => {
  it('asks each question once and uses the answers', async () => {
    // Arrange
    const root = initProject()
    const picks = [
      'custom',
      'hono',
      'sqlite',
      'kysely',
      'none',
      'password',
      false,
      false,
      false,
      'console',
      'unknown',
      true,
      'claude',
      true,
    ]
    const io = initIo(root, { interactive: true, picks })

    // Act
    const code = await run(['init', '--no-install'], io)

    // Assert
    expect(code).toBe(0)
    expect(io.questions).toHaveLength(14)
    const auth = readFileSync(join(root, 'auth.ts'), 'utf8')
    expect(auth).toContain("kyselyAdapter(db, { type: 'sqlite' })")
    expect(auth).not.toContain('twoFactor')
    expect(io.lines.join('\n')).toContain('npx @authward/cli migrate')
    expect(io.lines.join('\n')).toContain('npx @authward/cli skills add')
  })

  it('skips questions a flag already answers', async () => {
    // Arrange
    const io = initIo(initProject(), { interactive: true })

    // Act
    await run(
      ['init', '--framework', 'express', '--database', 'memory', '--no-skills', '--no-install'],
      io,
    )

    // Assert
    expect(io.questions).toEqual([
      'Choose your setup',
      'Add ready-made sign-in screens?',
      'How can users sign in?',
      'Offer two-factor sign-in?',
      'Keep an audit log?',
      'Offer passkey registration and sign-in?',
      'How should the server send verification and reset emails?',
      'Where will it run? Rate limits need the header with the visitor IP.',
      'Go ahead?',
    ])
  })

  it('changes nothing when the person cancels', async () => {
    // Arrange
    const root = initProject()
    const io = initIo(root, { interactive: true, picks: ['custom', 'next', undefined] })

    // Act
    const code = await run(['init'], io)

    // Assert
    expect(code).toBe(1)
    expect(io.lines).toContain('Setup stopped. Nothing was changed.')
    expect(existsSync(join(root, 'lib/auth.ts'))).toBe(false)
    expect(io.installs).toEqual([])
  })

  it('adds the AI agent skills of the packages it installed', async () => {
    // Arrange
    const root = initProject()
    installSkill(root, 'core')
    const io = initIo(root, {
      interactive: true,
      picks: [
        'custom',
        'express',
        'memory',
        'none',
        'password',
        false,
        false,
        false,
        'console',
        'unknown',
        true,
        'all',
        true,
      ],
    })

    // Act
    await run(['init'], io)

    // Assert
    expect(existsSync(join(root, '.claude/skills/authward-core/SKILL.md'))).toBe(true)
    expect(existsSync(join(root, '.agents/skills/authward-core/references/api.md'))).toBe(true)
    expect(io.lines.join('\n')).toMatch(
      /Added AI agent skills to \.claude\/skills and \.agents\/skills: authward-core/,
    )
  })
})
