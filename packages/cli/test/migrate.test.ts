import { PGlite } from '@electric-sql/pglite'
import { describe, expect, it } from 'vitest'
import { run } from '../src/run'
import { fakeIo, tempDir } from './helpers'

async function tableNames(dataDir: string): Promise<string[]> {
  const pglite = new PGlite(dataDir)
  const result = await pglite.query<{ table_name: string }>(
    "select table_name from information_schema.tables where table_schema = 'public' order by table_name",
  )
  await pglite.close()
  return result.rows.map((row) => row.table_name)
}

describe('migrate', () => {
  it('shows the SQL, asks, and does nothing on no', async () => {
    // Arrange
    process.env.AUTHWARD_CLI_TEST_DB = tempDir()
    const io = fakeIo(false)

    // Act
    const code = await run(['migrate', '--config', 'kysely-auth.ts'], io)

    // Assert
    expect(code).toBe(1)
    expect(io.lines[0]).toContain('create table "user"')
    expect(io.asked).toEqual(['Run these statements?'])
    expect(await tableNames(process.env.AUTHWARD_CLI_TEST_DB)).toEqual([])
  })

  it('creates the tables with --yes, then finds nothing to do', async () => {
    // Arrange
    process.env.AUTHWARD_CLI_TEST_DB = tempDir()
    const io = fakeIo()

    // Act
    const first = await run(['migrate', '--config', 'kysely-auth.ts', '--yes'], io)
    const second = await run(['migrate', '--config', 'kysely-auth.ts', '-y'], io)

    // Assert
    expect([first, second]).toEqual([0, 0])
    expect(io.lines).toContain('Created 4 tables and added 0 columns and 0 indexes.')
    expect(io.lines.at(-1)).toBe('The database is up to date.')
    expect(await tableNames(process.env.AUTHWARD_CLI_TEST_DB)).toEqual([
      'account',
      'session',
      'user',
      'verification',
    ])
  })

  it('works only with the Kysely adapter', async () => {
    // Arrange
    const io = fakeIo()

    // Act
    const code = await run(['migrate', '--config', 'drizzle-auth.ts'], io)

    // Assert
    expect(code).toBe(1)
    expect(io.errors[0]).toContain('`migrate` works with the Kysely adapter')
  })
})
