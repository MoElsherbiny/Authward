import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadAuth } from '../src/load-config'
import { run } from '../src/run'
import { fakeIo, tempDir } from './helpers'

const FIXTURES = join(import.meta.dirname, 'fixtures')

afterEach(() => {
  delete process.env.ALIASED_SECRET
  delete process.env.PRIVATE_URL
})

/** Runs `generate` on an auth file with this text and returns the error it prints. */
async function errorFor(text: string, flags: string[] = []): Promise<string> {
  const cwd = tempDir()
  writeFileSync(join(cwd, 'auth.ts'), text)
  const io = { ...fakeIo(), cwd }
  await run(['generate', ...flags], io)
  return io.errors.join('\n')
}

describe('loading an auth file outside its framework', () => {
  it('resolves path aliases, server-only and framework modules', async () => {
    // Arrange
    process.env.ALIASED_SECRET = 'Zq8vN3rT6yB1kW4mP7xC0hJ5dF2sL9gAeU3oI6tR8nV'

    // Act
    const loaded = await loadAuth(join(FIXTURES, 'aliased'), undefined)

    // Assert
    expect(loaded.options.appName).toBe('Aliased')
    expect(loaded.tables.map((table) => table.model)).toContain('session')
  })

  it('reads the schema before the Prisma client is generated', async () => {
    // Act
    const loaded = await loadAuth(join(FIXTURES, 'prisma-first'), undefined)

    // Assert
    expect(loaded.adapter.id).toBe('prisma')
    expect(loaded.tables.map((table) => table.model)).toContain('user')
  })
})

describe('errors from an auth file', () => {
  it('shows the message of a bad Authward option', async () => {
    const io = fakeIo()
    await run(['generate', '--config', 'bad-auth.ts'], io)
    expect(io.errors[0]).toContain('Invalid option "secret"')
  })

  it('names a package that is not installed', async () => {
    expect(await errorFor("import '@scope/not-here/sub'\nexport const auth = 1\n")).toContain(
      'It imports "@scope/not-here/sub", which isn\'t installed. Run `npm install @scope/not-here`.',
    )
  })

  it('names an alias it could not resolve', async () => {
    expect(await errorFor("import { db } from '@/db'\nexport const auth = db\n")).toContain(
      '"@/db", which looks like a path alias',
    )
  })

  it('gives the place of a syntax error without the source', async () => {
    const error = await errorFor("export const auth = 1\nconst key = 'private-detail' 'x'\n")
    expect(error).toMatch(/syntax error at line 2, column \d+/)
    expect(error).not.toContain('private-detail')
  })

  it('hides other errors unless --verbose asks for them', async () => {
    const text = "throw new TypeError('private-detail')\n"
    const quiet = await errorFor(text)
    expect(quiet).toContain('It threw a TypeError.')
    expect(quiet).toContain('--verbose')
    expect(quiet).not.toContain('private-detail')
    expect(await errorFor(text, ['--verbose'])).toContain('private-detail')
  })

  it('puts the variable name where a message repeats its value', async () => {
    // Arrange
    process.env.PRIVATE_URL = 'not a url with private-detail'
    const cwd = join(FIXTURES, 'private-url')

    // Act
    const io = { ...fakeIo(), cwd }
    await run(['generate'], io)

    // Assert
    expect(io.errors[0]).toContain('Invalid option "baseURL": "<PRIVATE_URL>"')
    expect(io.errors[0]).not.toContain('private-detail')
  })

  it('clears the CLI global flag after loading and wraps env file read failures', async () => {
    // Arrange
    const cwd = tempDir()
    writeFileSync(join(cwd, 'auth.ts'), 'export const auth = 1\n')
    writeFileSync(join(cwd, '.env'), 'BROKEN=1\n')
    const spy = vi.spyOn(process, 'loadEnvFile').mockImplementation(() => {
      throw new Error('EACCES: permission denied')
    })

    // Act
    const io = { ...fakeIo(), cwd }
    const code = await run(['generate'], io)
    spy.mockRestore()
    await run(['generate', '--config', 'bad-auth.ts'], fakeIo())

    // Assert
    expect(code).toBe(1)
    expect(io.errors[0]).toContain('Could not read .env')
    expect((globalThis as Record<symbol, unknown>)[Symbol.for('authward.cli')]).toBeUndefined()
  })
})
