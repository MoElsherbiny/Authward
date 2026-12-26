import { type Adapter, createAuth, createKeyring, seal, unseal } from '@authward/core'
import { memoryAdapter } from '@authward/memory'
import { describe, expect, it, vi } from 'vitest'
import { run } from '../src/run'
import { fakeIo, tempDir } from './helpers'

const OLD = 'k9X2mQ7vL4pR8sT1wY6zA3bC5dE0fG2hJ7nM'
const NEW = 'Zq8Wn3Lp6Rt1Vy4Bx7Cm2Dk5Fh9Gj0Hs3Ka8'
const CONFIG = ['--config', 'rotated-auth.ts']

/** A database with one provider token sealed under `secret`. */
async function seeded(secret: string): Promise<Adapter> {
  const adapter = memoryAdapter()
  const { store } = await createAuth({ secret: OLD, database: adapter }).$context
  const accessToken = await seal({ keyring: createKeyring(secret) }, 'oauth-tokens', 'at-1')
  await store.create('account', { userId: 'u', providerId: 'github', accountId: '1', accessToken })
  Object.assign(globalThis, { rotatedAdapter: adapter })
  return adapter
}

const tokenOf = async (adapter: Adapter) =>
  String((await adapter.findMany({ model: 'account' }))[0]?.accessToken)

describe('reseal', () => {
  it('moves values to the current secret, so the old one can go', async () => {
    // Arrange
    const adapter = await seeded(OLD)
    const io = fakeIo()

    // Act
    const code = await run(['reseal', '--yes', ...CONFIG], io)

    // Assert
    const opened = await unseal(
      { keyring: createKeyring(NEW) },
      'oauth-tokens',
      await tokenOf(adapter),
    )
    expect(opened).toBe('at-1')
    expect(code).toBe(0)
    expect(io.lines.join('\n')).toContain('account.accessToken: 1 value to move')
    expect(io.lines.join('\n')).toContain('No sealed value needs an old secret.')
  })

  it('writes nothing with --preview or when the person says no', async () => {
    // Arrange
    const adapter = await seeded(OLD)
    const before = await tokenOf(adapter)

    // Act
    const preview = await run(['reseal', '--preview', ...CONFIG], fakeIo())
    const refused = await run(['reseal', ...CONFIG], fakeIo(false))

    // Assert
    expect([preview, refused]).toEqual([1, 1])
    expect(await tokenOf(adapter)).toBe(before)
  })

  it('fails and says so when no secret opens a value', async () => {
    // Arrange
    await seeded('another secret that nobody kept 1234567')
    const io = fakeIo()

    // Act
    const code = await run(['reseal', '--yes', ...CONFIG], io)

    // Assert
    expect(code).toBe(1)
    expect(io.errors.join()).toContain('1 could not be opened')
  })

  it('explains what to do for a file that exports only options', async () => {
    // Arrange
    const io = fakeIo()

    // Act
    const code = await run(['reseal', '--config', 'worker-auth.ts'], io)

    // Assert
    expect(code).toBe(1)
    expect(io.errors.join()).toContain('auth.api.resealSecrets(')
  })

  it('closes adapters that expose close() in reseal, doctor and generate', async () => {
    // Arrange
    const adapter = await seeded(OLD)
    const close = vi.fn(async () => {})
    Object.assign(adapter, { close })

    // Act
    await run(['reseal', '--preview', ...CONFIG], fakeIo())
    await run(['doctor', ...CONFIG], fakeIo())
    await run(
      ['generate', ...CONFIG, '--adapter', 'sql', '--output', `${tempDir()}/out.sql`],
      fakeIo(),
    )

    // Assert
    expect(close).toHaveBeenCalledTimes(3)
  })
})
