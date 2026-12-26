import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run } from '../src/run'
import { fakeIo, tempDir } from './helpers'

describe('generate', () => {
  it('writes a Drizzle schema for the provider the adapter uses, with custom fields', async () => {
    // Arrange
    const io = fakeIo()
    const output = join(tempDir(), 'auth-schema.ts')

    // Act
    const code = await run(['generate', '--config', 'drizzle-auth.ts', '--output', output], io)

    // Assert
    expect(code).toBe(0)
    const schema = readFileSync(output, 'utf8')
    expect(schema).toContain("from 'drizzle-orm/mysql-core'")
    expect(schema).toContain("    id: varchar('id', { length: 255 }).primaryKey(),")
    expect(schema).toContain("    company: text('company'),")
    expect(schema).toContain(".references(() => user.id, { onDelete: 'cascade' })")
    expect(io.lines[0]).toContain('(drizzle, mysql, 4 tables)')
  })

  it('writes Prisma models and SQL when asked', async () => {
    // Arrange
    const dir = tempDir()
    const io = fakeIo()

    // Act
    await run(
      [
        'generate',
        '--config',
        'drizzle-auth.ts',
        '--adapter',
        'prisma',
        '--output',
        join(dir, 'a.prisma'),
      ],
      io,
    )
    await run(
      [
        'generate',
        '--config',
        'drizzle-auth.ts',
        '--adapter',
        'sql',
        '--provider',
        'sqlite',
        '--output',
        join(dir, 'a.sql'),
      ],
      io,
    )

    // Assert
    expect(readFileSync(join(dir, 'a.prisma'), 'utf8')).toContain('model User {')
    expect(readFileSync(join(dir, 'a.sql'), 'utf8')).toContain('create table "user"')
  })

  it('uses integer ids when the setup asks the database for ids', async () => {
    // Arrange
    const io = fakeIo()
    const output = join(tempDir(), 'schema.ts')

    // Act
    await run(
      [
        'generate',
        '--config',
        'memory-auth.ts',
        '--adapter',
        'drizzle',
        '--provider',
        'pg',
        '--output',
        output,
      ],
      io,
    )

    // Assert
    expect(readFileSync(output, 'utf8')).toContain(
      "id: integer('id').generatedByDefaultAsIdentity().primaryKey(),",
    )
  })

  it('asks before replacing a file, and keeps it on no', async () => {
    // Arrange
    const io = fakeIo(false)
    const output = join(tempDir(), 'auth.prisma')
    writeFileSync(output, 'mine')

    // Act
    const code = await run(
      ['generate', '--config', 'drizzle-auth.ts', '--adapter', 'prisma', '--output', output],
      io,
    )

    // Assert
    expect(code).toBe(1)
    expect(io.asked).toHaveLength(1)
    expect(readFileSync(output, 'utf8')).toBe('mine')
  })

  it('explains what is wrong in one line', async () => {
    // Arrange
    const io = fakeIo()

    // Act
    const codes = [
      await run(['generate', '--config', 'missing.ts'], io),
      await run(['generate', '--config', 'not-auth.ts'], io),
      await run(['generate', '--config', 'memory-auth.ts'], io),
      await run(['generate', '--config', 'drizzle-auth.ts', '--provider', 'oracle'], io),
      await run(['generate', '--config', 'bad-auth.ts'], io),
    ]

    // Assert
    expect(codes).toEqual([1, 1, 1, 1, 1])
    expect(io.errors[0]).toBe('No auth file at missing.ts.')
    expect(io.errors[1]).toContain('must export your Authward instance')
    expect(io.errors[2]).toContain("Can't generate a schema for the memory adapter")
    expect(io.errors[3]).toBe('--provider for drizzle must be one of: pg, mysql, sqlite.')
    expect(io.errors[4]).toMatch(/bad-auth\.ts\. Invalid option "secret"/)
  })

  it('finds auth.ts in the usual places', async () => {
    // Arrange
    const io = { ...fakeIo(), cwd: tempDir() }

    // Act
    const code = await run(['generate'], io)

    // Assert
    expect(code).toBe(1)
    expect(io.errors[0]).toContain('No auth file found')
    expect(existsSync(join(io.cwd, 'auth-schema.ts'))).toBe(false)
  })
})

describe('generate from authOptions', () => {
  it('reads the tables of a file that exports only its options', async () => {
    // Arrange
    const io = fakeIo()
    const output = join(tempDir(), 'auth-schema.ts')
    const args = ['generate', '--config', 'worker-auth.ts', '--output', output]

    // Act
    const code = await run([...args, '--adapter', 'drizzle', '--provider', 'sqlite'], io)

    // Assert
    expect(code).toBe(0)
    const schema = readFileSync(output, 'utf8')
    expect(schema).toContain("from 'drizzle-orm/sqlite-core'")
    expect(schema).toContain("company: text('company')")
  })

  it('asks for --adapter, since the file names no database', async () => {
    // Arrange
    const io = fakeIo()

    // Act
    const code = await run(['generate', '--config', 'worker-auth.ts'], io)

    // Assert
    expect(code).toBe(1)
    expect(io.errors[0]).toMatch(/exports authOptions, so pass --adapter/)
  })
})
