import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it } from 'vitest'
import { run } from '../src/run'
import { fakeIo, tempDir } from './helpers'

const grow = () => {
  process.env.AUTHWARD_CLI_TEST_GROWN = 'yes'
}
afterEach(() => {
  delete process.env.AUTHWARD_CLI_TEST_GROWN
})

async function generate(...args: string[]) {
  const io = fakeIo()
  const code = await run(['generate', '--config', 'growing-auth.ts', '--yes', ...args], io)
  return { code, io, text: [...io.lines, ...io.errors].join('\n') }
}

describe.each([
  ['drizzle', 'auth-schema.ts'],
  ['prisma', 'auth.prisma'],
  ['sql', 'auth.sql'],
])('generate --check for %s', (adapter, name) => {
  const args = (output: string) => [
    '--adapter',
    adapter,
    '--provider',
    'sqlite',
    '--output',
    output,
  ]

  it('passes a current file and fails an outdated one without touching it', async () => {
    // Arrange
    const output = join(tempDir(), name)
    await generate(...args(output))
    const written = readFileSync(output, 'utf8')

    // Act
    const current = await generate(...args(output), '--check')
    grow()
    const outdated = await generate(...args(output), '--check')

    // Assert
    expect(current).toMatchObject({ code: 0, text: expect.stringContaining('up to date') })
    expect(outdated.code).toBe(1)
    expect(outdated.text).toContain('out of date')
    expect(outdated.text).toMatch(/company/)
    expect(outdated.text).toMatch(/plan/)
    expect(readFileSync(output, 'utf8')).toBe(written)
  })
})

describe('generate --check', () => {
  it('ignores formatting and your own additions, and sees a lost index', async () => {
    // Arrange
    const output = join(tempDir(), 'auth-schema.ts')
    const args = ['--output', output]
    await generate(...args)
    const text = readFileSync(output, 'utf8')
    const mine = `${text
      .replaceAll("'", '"')
      .replaceAll('    ', '\t')
      .replace('  {\n', '  {\n\tnickname: text("nickname"),\n')}\nexport const notes = 1;\n`

    // Act
    writeFileSync(output, mine)
    const formatted = await generate(...args, '--check')
    writeFileSync(output, text.replace(/ {4}index\('session_expiresAt_idx'.*\n/, ''))
    const lost = await generate(...args, '--check')

    // Assert
    expect(formatted.code).toBe(0)
    expect(lost.code).toBe(1)
    expect(lost.text).toContain(
      `the table "session" needs: index('session_expiresAt_idx').on(table.expiresAt)`,
    )
  })

  it('needs a file to check', async () => {
    const result = await generate('--output', join(tempDir(), 'none.ts'), '--check')

    expect(result).toMatchObject({ code: 1, text: expect.stringContaining('to check') })
  })
})

describe('generate over an outdated setup', () => {
  it('loads it, lists the changes and warns about required columns', async () => {
    // Arrange
    const output = join(tempDir(), 'auth-schema.ts')
    await generate('--output', output)
    grow()

    // Act
    const { code, text } = await generate('--output', output)

    // Assert
    expect(code).toBe(0)
    expect(text).toContain('Changes to')
    expect(text).toContain('Required, with no default: user.company.')
    expect(readFileSync(output, 'utf8')).toContain(`.default('it\\'s free').notNull()`)
  })
})

describe('generate --diff', () => {
  it('writes SQL files that upgrade a live SQLite or D1 database step by step', async () => {
    // Arrange
    const dir = tempDir()
    const sql = (file: string) => ['--adapter', 'sql', '--output', join(dir, file)]
    const first = await generate(...sql('0001_auth.sql'), '--provider', 'sqlite')
    const none = await generate(...sql('0002_none.sql'), '--provider', 'sqlite', '--diff')

    // Act
    grow()
    const stale = await generate(...sql('x.sql'), '--provider', 'sqlite', '--check')
    const second = await generate(...sql('0002_plan.sql'), '--provider', 'sqlite', '--diff')
    const after = await generate(...sql('x.sql'), '--provider', 'sqlite', '--check')

    // Assert
    expect([first.code, none.code, stale.code, second.code, after.code]).toEqual([0, 0, 1, 0, 0])
    expect(none.text).toBe('Nothing changed since the last file.')
    expect(existsSync(join(dir, '0002_none.sql'))).toBe(false)
    const db = new DatabaseSync(':memory:')
    db.exec(readFileSync(join(dir, '0001_auth.sql'), 'utf8'))
    db.exec(
      `insert into user (id, name, email, emailVerified, createdAt, updatedAt) values ('1', 'Ada', 'a@x.io', 1, '', '')`,
    )
    db.exec(readFileSync(join(dir, '0002_plan.sql'), 'utf8'))
    expect(db.prepare('select plan, company from user').get()).toEqual({
      plan: "it's free",
      company: null,
    })
  })

  it('explains a missing first file, a used name and another adapter', async () => {
    const dir = tempDir()
    const sql = ['--adapter', 'sql', '--provider', 'sqlite', '--output', join(dir, 'a.sql')]

    const missing = await generate(...sql, '--diff')
    await generate(...sql)
    grow()
    const used = await generate(...sql, '--diff')
    const drizzle = await generate('--diff')

    expect([missing.code, used.code, drizzle.code]).toEqual([1, 1, 1])
    expect(missing.text).toContain('without --diff for the first file')
    expect(used.text).toContain('exists. Pass --output')
    expect(drizzle.text).toContain('Pass --adapter sql')
  })
})

describe('doctor', () => {
  it('warns about a Drizzle schema that lacks a table or column', async () => {
    // Arrange
    grow()
    const io = fakeIo()

    // Act
    await run(['doctor', '--config', 'growing-auth.ts'], io)

    // Assert
    expect(io.lines.join('\n')).toMatch(
      /! Your schema lacks \d+ things your setup needs, such as: /,
    )
  })

  it('compares the schema file when the adapter has no schema', async () => {
    // Arrange
    const output = join(tempDir(), 'auth-schema.ts')
    await generate('--output', output)
    const io = fakeIo()
    const args = ['doctor', '--config', 'growing-auth.ts', '--output', output]

    // Act
    await run(args, io)
    writeFileSync(output, '')
    await run(args, io)

    // Assert
    expect(io.lines.some((line) => line.endsWith('auth-schema.ts is up to date.'))).toBe(true)
    expect(io.lines.join('\n')).toContain('the table "user" is missing')
  })
})

describe('the Prisma provider', () => {
  it('comes from the datasource in schema.prisma when nothing else names it', async () => {
    // Arrange
    const io = { ...fakeIo(), cwd: tempDir() }
    writeFileSync(join(io.cwd, 'schema.prisma'), 'datasource db {\n  provider = "mysql"\n}\n')
    const config = join(import.meta.dirname, 'fixtures', 'memory-auth.ts')

    // Act
    await run(['generate', '--config', config, '--adapter', 'prisma'], io)

    // Assert
    expect(readFileSync(join(io.cwd, 'auth.prisma'), 'utf8')).toContain(
      'userAgent String? @db.Text',
    )
  })
})

describe('--schema', () => {
  it('puts the tables in a PostgreSQL schema, and is refused elsewhere', async () => {
    // Arrange
    const dir = tempDir()
    const args = (adapter: string, provider: string) => [
      ...['--adapter', adapter, '--provider', provider, '--schema', 'auth'],
      ...['--output', join(dir, `${adapter}.txt`)],
    ]

    // Act
    const codes = [
      (await generate(...args('drizzle', 'pg'))).code,
      (await generate(...args('prisma', 'postgresql'))).code,
      (await generate(...args('sql', 'postgres'))).code,
      (await generate(...args('sql', 'sqlite'))).code,
    ]

    // Assert
    expect(codes).toEqual([0, 0, 0, 1])
    const read = (adapter: string) => readFileSync(join(dir, `${adapter}.txt`), 'utf8')
    expect(read('drizzle')).toContain("const authSchema = pgSchema('auth')")
    expect(read('drizzle')).toContain("authSchema.table(\n  'user'")
    expect(read('prisma')).toContain('@@schema("auth")')
    expect(read('sql')).toContain('create table "auth"."user"')
    expect(read('sql')).toContain('references "auth"."user" ("id")')
  })
})
