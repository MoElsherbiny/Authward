import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { projectChecks } from '../src/doctor/project-checks'
import { isGitIgnored } from '../src/git-ignore'
import { run } from '../src/run'
import { tempDir } from './helpers'
import { initIo, initProject } from './init-helpers'

function monorepo(rules: string): { root: string; app: string } {
  const root = tempDir()
  const app = join(root, 'apps/web')
  mkdirSync(join(root, '.git'))
  mkdirSync(app, { recursive: true })
  writeFileSync(join(root, '.gitignore'), rules)
  writeFileSync(join(app, 'package.json'), '{}')
  return { root, app }
}

describe('isGitIgnored', () => {
  it.each([
    ['.env*', '.env.local', true],
    ['*.local', '.env.local', true],
    ['/.env', '.env', true],
    ['**/.env', '.env', true],
    ['.env.[ln]ocal', '.env.local', true],
    ['.env', '.env.local', false],
    ['.env*\n!.env.local', '.env.local', false],
    ['config/.env', '.env', false],
    // A trailing slash matches folders only, so git would commit this file.
    ['.env/', '.env', false],
    ['# .env', '.env', false],
  ])('%j and %s gives %s', (rules, file, expected) => {
    expect(isGitIgnored(initProject({}, rules), file)).toBe(expected)
  })

  it.each([
    ['.env*', true],
    ['apps/web/.env.local', true],
    ['apps/', true],
    ['/.env.local', false],
  ])('applies the root rule %j to an app in a monorepo', (rules, expected) => {
    expect(isGitIgnored(monorepo(rules).app, '.env.local')).toBe(expected)
  })

  it('lets a nested .gitignore undo the root one', () => {
    // Arrange
    const { app } = monorepo('.env*\n')
    writeFileSync(join(app, '.gitignore'), '!.env.local\n')

    // Assert
    expect(isGitIgnored(app, '.env.local')).toBe(false)
  })
})

it('writes the secret and passes doctor in a monorepo app', async () => {
  // Arrange
  const { app } = monorepo('.env*\n')
  const io = initIo(app)

  // Act
  await run(
    ['init', '--yes', '--mode', 'quick', '--framework', 'next', '--no-install', '--no-skills'],
    io,
  )

  // Assert
  expect(io.lines.join('\n')).toContain('AUTH_SECRET is in .env.local')
  expect(projectChecks(app).map((finding) => finding.level)).toEqual(['ok'])
})

it('reports a .dev.vars file git would commit', () => {
  // Arrange
  const root = initProject({}, 'node_modules\n')
  writeFileSync(join(root, '.dev.vars'), 'AUTH_SECRET=x\n')

  // Assert
  expect(projectChecks(root)[0]).toMatchObject({ level: 'error' })
  expect(projectChecks(root)[0]?.message).toContain('.dev.vars is not in .gitignore')
})
