import { describe, expect, it } from 'vitest'
import { run } from '../src/run'
import { fakeIo, tempDir } from './helpers'

describe('doctor', () => {
  it('fails a secret written in the auth file and asks for baseURL', async () => {
    // Arrange
    const io = fakeIo()

    // Act
    const code = await run(['doctor', '--config', 'memory-auth.ts'], io)

    // Assert
    expect(code).toBe(1)
    expect(io.lines).toContain(
      '✗ The secret is written in your auth file, so it ends up in git. Read it from AUTH_SECRET instead.',
    )
    expect(io.lines.some((line) => line.startsWith('! No baseURL.'))).toBe(true)
    expect(io.lines.at(-1)).toMatch(/^\n1 problem and \d+ warnings?\.$/)
  })

  it('refuses ephemeral storage in production even with a strong secret', async () => {
    process.env.DOCTOR_TEST_SECRET = crypto.randomUUID() + crypto.randomUUID()
    try {
      const io = fakeIo()
      expect(await run(['doctor', '--production', '--config', 'doctor-auth.ts'], io)).toBe(1)
      expect(io.lines.join(' ')).toContain('persistent storage')
    } finally {
      delete process.env.DOCTOR_TEST_SECRET
    }
  })

  it('passes a setup that reads its secret from the environment', async () => {
    // Arrange
    process.env.DOCTOR_TEST_SECRET = 'Zq8vN3rT6yB1kW4mP7xC0hJ5dF2sL9gAeU3oI6tR8nV'
    const io = fakeIo()

    // Act
    const code = await run(['doctor', '--config', 'doctor-auth.ts'], io)

    // Assert
    expect(code).toBe(0)
    expect(io.lines).toContain('✓ The secret is long enough.')
    expect(io.lines).toContain('✓ baseURL is https://app.example.com.')
    expect(io.lines).toContain('✓ Plugins: audit-log, two-factor.')
    expect(io.lines.at(-1)).toBe('\nNo problems found.')
    delete process.env.DOCTOR_TEST_SECRET
  })

  it('reports schema changes for the Kysely adapter without making them', async () => {
    // Arrange
    process.env.AUTHWARD_CLI_TEST_DB = tempDir()
    const io = fakeIo()

    // Act
    await run(['doctor', '--config', 'kysely-auth.ts'], io)
    const after = fakeIo()
    await run(['doctor', '--config', 'kysely-auth.ts'], after)

    // Assert
    const pending = io.lines.find((line) => line.includes('schema changes'))
    expect(pending).toMatch(
      /^! The database needs \d+ schema changes\. Run `npx @authward\/cli migrate`\.$/,
    )
    expect(after.lines).toContain(pending)
  })

  it('reads the options of a Worker file that exports authOptions', async () => {
    // Arrange
    const io = fakeIo()
    const saved = process.env.AUTH_SECRET
    delete process.env.AUTH_SECRET

    // Act
    const code = await run(['doctor', '--config', 'worker-auth.ts'], io)

    // Assert
    expect(code).toBe(0)
    expect(io.lines.some((line) => line.startsWith('! No secret is set here.'))).toBe(true)
    expect(io.lines).toContain(
      '! No `sendResetPassword` in `authOptions`. Check that the function that builds auth adds it.',
    )
    if (saved !== undefined) process.env.AUTH_SECRET = saved
  })
})
