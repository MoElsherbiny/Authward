import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import manifest from '../package.json' with { type: 'json' }
import { run } from '../src/run'
import { initIo, initProject } from './init-helpers'

/** `init` installs the packages of its own release. */
const { version } = manifest

const NEXT_POSTGRES = ['init', '--yes', '--framework', 'next', '--database', 'postgres']

describe('init without a terminal', () => {
  it('asks for --yes instead of guessing', async () => {
    // Arrange
    const io = initIo(initProject())

    // Act
    const code = await run(['init', '--framework', 'next'], io)

    // Assert
    expect(code).toBe(1)
    expect(io.errors.join('\n')).toMatch(/--yes/)
    expect(io.installs).toEqual([])
  })

  it('installs only the packages Next.js and PostgreSQL with Drizzle need', async () => {
    // Arrange
    const io = initIo(initProject({ packageManager: 'pnpm@10.0.0' }))

    // Act
    const code = await run(NEXT_POSTGRES, io)

    // Assert
    expect(code).toBe(0)
    expect(io.installs).toEqual([
      {
        manager: 'pnpm',
        args: [
          'add',
          `@authward/core@${version}`,
          `@authward/next@${version}`,
          `@authward/drizzle@${version}`,
          'drizzle-orm@0.45',
          'pg',
          `@authward/plugins@${version}`,
          `@authward/client@${version}`,
        ],
      },
      {
        manager: 'pnpm',
        args: ['add', '-D', `@authward/cli@${version}`, 'drizzle-kit@0.31', '@types/pg'],
      },
    ])
  })

  it('writes the auth file, the route, the client and the Drizzle config', async () => {
    // Arrange
    const root = initProject()
    const io = initIo(root)

    // Act
    await run(NEXT_POSTGRES, io)

    // Assert
    const auth = readFileSync(join(root, 'lib/auth.ts'), 'utf8')
    expect(auth).toContain("drizzleAdapter(db, { provider: 'pg' })")
    expect(auth).toContain('plugins: [twoFactor(), auditLog()]')
    expect(auth).not.toMatch(/AUTH_SECRET=/)
    const route = readFileSync(join(root, 'app/api/auth/[...all]/route.ts'), 'utf8')
    expect(route).toContain(
      'export const { GET, POST, PUT, PATCH, DELETE, OPTIONS } = toNextJsHandler(auth)',
    )
    expect(readFileSync(join(root, 'lib/auth-client.ts'), 'utf8')).toContain(
      "from '@authward/client/react'",
    )
    expect(readFileSync(join(root, 'drizzle.config.ts'), 'utf8')).toContain("dialect: 'postgresql'")
  })

  it('puts AUTH_SECRET in .env.local only because git ignores it', async () => {
    // Arrange
    const root = initProject()
    const io = initIo(root)

    // Act
    await run(NEXT_POSTGRES, io)

    // Assert
    expect(readFileSync(join(root, '.env.local'), 'utf8')).toMatch(/^AUTH_SECRET=[\w-]{43}\n$/)
    expect(io.lines.join('\n')).not.toMatch(/AUTH_SECRET=[\w-]{43}/)
  })

  it('never writes a secret to an env file git would commit', async () => {
    // Arrange
    const root = initProject({}, 'node_modules\n')
    const io = initIo(root)

    // Act
    await run(NEXT_POSTGRES, io)

    // Assert
    expect(existsSync(join(root, '.env.local'))).toBe(false)
    expect(io.lines.join('\n')).toMatch(/Add \.env\.local to \.gitignore first/)
  })

  it('keeps an AUTH_SECRET that is already there', async () => {
    // Arrange
    const root = initProject()
    writeFileSync(join(root, '.env.local'), 'AUTH_SECRET=keep-me\n')
    const io = initIo(root)

    // Act
    await run(NEXT_POSTGRES, io)

    // Assert
    expect(readFileSync(join(root, '.env.local'), 'utf8')).toBe('AUTH_SECRET=keep-me\n')
  })

  it('leaves out packages the project already has', async () => {
    // Arrange
    const deps = { dependencies: { '@authward/core': '1.0.0', pg: '8.0.0', next: '16.0.0' } }
    const io = initIo(initProject(deps))

    // Act
    await run(['init', '--yes', '--database', 'postgres', '--no-plugins'], io)

    // Assert
    const first = io.installs[0]?.args ?? []
    expect(first.join(' ')).not.toMatch(/@authward\/(core|plugins)/)
    expect(first).not.toContain('pg')
    // The version follows the Authward packages the project already has.
    expect(first).toContain('@authward/next@1.0.0')
  })

  it('keeps an auth file of yours', async () => {
    // Arrange
    const root = initProject()
    mkdirSync(join(root, 'lib'))
    writeFileSync(join(root, 'lib/auth.ts'), '// mine\n')
    const io = initIo(root)

    // Act
    await run(NEXT_POSTGRES, io)

    // Assert
    expect(readFileSync(join(root, 'lib/auth.ts'), 'utf8')).toBe('// mine\n')
    expect(io.lines).toContain('Kept your lib/auth.ts. It was already there.')
  })

  it('writes nothing when the install fails', async () => {
    // Arrange
    const root = initProject()
    const io = initIo(root, { installCode: 1 })

    // Act
    const code = await run(NEXT_POSTGRES, io)

    // Assert
    expect(code).toBe(1)
    expect(existsSync(join(root, 'lib/auth.ts'))).toBe(false)
    expect(io.errors.join('\n')).toMatch(/no files were written/)
  })

  it.each([
    [['--framework', 'rails'], /Unknown --framework "rails"/],
    [['--framework', 'next', '--database', 'd1'], /--database d1 doesn't work with Next\.js/],
    [['--framework', 'next', '--database', 'mongodb', '--orm', 'prisma'], /--orm prisma/],
    [['--framework', 'next', '--database', 'postgres', '--pm', 'pip'], /Unknown --pm "pip"/],
  ])('refuses %j with a message that names the choices', async (flags, message) => {
    // Arrange
    const io = initIo(initProject())

    // Act
    const code = await run(['init', '--yes', ...flags], io)

    // Assert
    expect(code).toBe(1)
    expect(io.errors.join('\n')).toMatch(message)
    expect(io.installs).toEqual([])
  })
})

describe('init on Cloudflare Workers', () => {
  it('writes getAuth(env) and authOptions for D1', async () => {
    // Arrange
    const root = initProject({ devDependencies: { wrangler: '4.0.0' } }, '.dev.vars\n')
    mkdirSync(join(root, 'src'))
    const io = initIo(root)

    // Act
    const code = await run(['init', '--yes', '--database', 'd1', '--no-install'], io)

    // Assert
    expect(code).toBe(0)
    const auth = readFileSync(join(root, 'src/auth.ts'), 'utf8')
    expect(auth).toContain('export function getAuth(env: AuthEnv)')
    expect(auth).toContain('export const authOptions = {')
    expect(auth).toContain("provider: 'sqlite', transactions: false")
    expect(readFileSync(join(root, '.dev.vars'), 'utf8')).toMatch(/^AUTH_SECRET=/)
    expect(io.lines.join('\n')).toContain('npx wrangler secret put AUTH_SECRET')
    expect(io.lines.join('\n')).toContain(
      'npx @authward/cli generate --adapter drizzle --provider sqlite',
    )
    expect(io.lines.join('\n')).toContain('npx @authward/cli skills add')
    expect(io.installs).toEqual([])
  })
})
