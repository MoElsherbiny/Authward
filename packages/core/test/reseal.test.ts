import { describe, expect, it, vi } from 'vitest'
import { createAuth } from '../src/create-auth'
import { createKeyring } from '../src/crypto/keyring'
import { seal, unseal } from '../src/crypto/sealed'
import type { AuthPlugin } from '../src/plugins/types'
import { openColumn, type SealedColumn } from '../src/storage/sealed-column'
import { BASE } from './fixtures/email-auth'
import { fakeAdapter, TEST_SECRET } from './fixtures/fake-adapter'

const NEW_SECRET = 'Zq8Wn3Lp6Rt1Vy4Bx7Cm2Dk5Fh9Gj0Hs3Ka8'
const COLUMN: SealedColumn = { model: 'vault', field: 'secret', purpose: 'vault' }
const oldKeys = { keyring: createKeyring(TEST_SECRET) }
const newKeys = { keyring: createKeyring(NEW_SECRET) }

const vault: AuthPlugin = {
  id: 'vault',
  schema: { vault: { fields: { secret: { type: 'string' }, code: { type: 'string' } } } },
  sealed: [COLUMN],
  keyed: [{ model: 'vault', field: 'code', note: 'Make new codes.' }],
}

/** An app that rotated from TEST_SECRET to NEW_SECRET, with `rows` sealed values. */
async function rotated(rows: number, warn = vi.fn()) {
  const adapter = fakeAdapter()
  const auth = createAuth({
    secret: NEW_SECRET,
    previousSecrets: [TEST_SECRET],
    database: adapter,
    baseURL: BASE,
    plugins: [vault],
    logger: { log: warn },
  })
  const { store } = await auth.$context
  for (let i = 0; i < rows; i++)
    await store.create('vault', { secret: await seal(oldKeys, 'vault', `v${i}`), code: 'h' })
  return { auth, adapter, warn }
}

const openedWithNew = (rows: readonly Record<string, unknown>[] = []) =>
  Promise.all(rows.map((row) => unseal(newKeys, 'vault', String(row.secret))))

describe('resealSecrets', () => {
  it('moves every row of every declared column, across pages', async () => {
    // Arrange
    const { auth, adapter } = await rotated(3)
    const { store } = await auth.$context
    // Empty rows fill two pages. Sealing hundreds of values here would only test Web Crypto.
    for (let i = 0; i < 250; i++) await store.create('vault', { secret: '', code: 'h' })
    const rows = adapter.tables.vault ?? []
    const place = ['a', 'm', 'zz']
    for (const [index, id] of place.entries()) Object.assign(rows[index] ?? {}, { id })

    // Act
    const report = await auth.api.resealSecrets({ body: {} })

    // Assert
    expect(report.columns).toContainEqual({
      model: 'vault',
      field: 'secret',
      current: 0,
      resealed: 3,
      unreadable: 0,
    })
    expect(report.remaining).toBe(0)
    expect(report.keyed).toEqual([
      { model: 'vault', field: 'code', rows: 253, note: 'Make new codes.' },
    ])
    expect(await openedWithNew(rows.slice(0, 3))).toEqual(['v0', 'v1', 'v2'])
  })

  it('only counts with dryRun, and finds nothing to do the second time', async () => {
    // Arrange
    const { auth, adapter } = await rotated(3)

    // Act
    const dry = await auth.api.resealSecrets({ body: { dryRun: true } })
    const untouched = await openedWithNew(adapter.tables.vault)
    await auth.api.resealSecrets({ body: {} })
    const again = await auth.api.resealSecrets({ body: {} })

    // Assert
    expect(dry.remaining).toBe(3)
    expect(untouched).toEqual([null, null, null])
    expect(again.columns.find((c) => c.model === 'vault')).toMatchObject({
      current: 3,
      resealed: 0,
    })
  })

  it('reports values no secret opens, and leaves them alone', async () => {
    // Arrange
    const { auth, adapter } = await rotated(1)
    const row = adapter.tables.vault?.[0]
    if (row) row.secret = 'not.sealed'

    // Act
    const report = await auth.api.resealSecrets({ body: {} })

    // Assert
    expect(report.columns.find((c) => c.model === 'vault')).toMatchObject({ unreadable: 1 })
    expect(row?.secret).toBe('not.sealed')
  })

  it('is not reachable over HTTP', async () => {
    // Arrange
    const { auth } = await rotated(0)

    // Act
    const response = await auth.handler(
      new Request(`${BASE}/api/auth/maintenance/reseal`, { method: 'POST' }),
    )

    // Assert
    expect(response.status).toBe(404)
  })
})

describe('openColumn', () => {
  it('saves a value again when only a retired secret opened it', async () => {
    // Arrange
    const { auth, adapter } = await rotated(1)
    const context = await auth.$context
    const [row] = await context.store.findMany<{ id: string }>('vault')

    // Act
    const value = await openColumn(context, COLUMN, row ?? { id: '' })

    // Assert
    expect(value).toBe('v0')
    expect(await openedWithNew(adapter.tables.vault)).toEqual(['v0'])
  })

  it('still answers when saving fails', async () => {
    // Arrange
    const { auth, adapter, warn } = await rotated(1)
    const context = await auth.$context
    const [row] = await context.store.findMany<{ id: string }>('vault')
    vi.spyOn(adapter, 'updateMany').mockRejectedValue(new Error('read-only'))

    // Act
    const value = await openColumn(context, COLUMN, row ?? { id: '' })

    // Assert
    expect(value).toBe('v0')
    expect(warn).toHaveBeenCalled()
  })
})
