import {
  type Adapter,
  cascadeDelete,
  type Row,
  type TableDefinition,
  tableKeys,
} from '@authward/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { idOf, rowOf } from './rows'
import { authWith, BASE, tables } from './setup'

/** A database with every table created, and how to let go of it. */
export interface Engine {
  readonly adapter: Adapter
  readonly close?: () => Promise<unknown>
}

type Json = Record<string, unknown>

/** Row 1 again, with other values in every unique column but the given ones. */
function clashOn(table: TableDefinition, columns: readonly string[]): Row {
  const unique = tableKeys(table)
    .filter((key) => key.unique)
    .flatMap((key) => key.columns)
  const changed = table.columns.filter(
    ({ name, references }) => unique.includes(name) && !columns.includes(name) && !references,
  )
  const other = rowOf(table, 9)
  return {
    ...rowOf(table, 1),
    id: idOf(table.name, 9),
    ...Object.fromEntries(changed.map(({ name }) => [name, other[name]])),
  }
}

/** Every column that points at a table. */
const pointersTo = (target: string) =>
  tables.flatMap((table) =>
    table.columns
      .filter((column) => column.references?.table === target)
      .map((column) => ({ model: table.name, field: column.name })),
  )

/** Uses every plugin table on one database. */
export function pluginTableCases(name: string, open: () => Promise<Engine>): void {
  describe(name, () => {
    let engine: Engine
    let auth: ReturnType<typeof authWith>
    beforeAll(async () => {
      engine = await open()
      auth = authWith(engine.adapter)
    })
    afterAll(() => engine?.close?.())

    it('stores a full and a sparse row in every table, and reads them back', async () => {
      for (const table of tables)
        for (const row of [rowOf(table, 1), rowOf(table, 2, true), rowOf(table, 3, true)]) {
          await engine.adapter.create({ model: table.name, data: row })
          const where = [{ field: 'id', value: row.id }]
          expect(await engine.adapter.findOne({ model: table.name, where })).toEqual(row)
        }
    })

    const keys = tables.flatMap((table) =>
      tableKeys(table)
        .filter((key) => key.unique)
        .map((key) => ({ table, key, label: key.name })),
    )
    it.each(keys)('enforces $label', async ({ table, key }) => {
      const data = clashOn(table, key.columns)

      const create = engine.adapter.create({ model: table.name, data })

      await expect(create).rejects.toMatchObject({ code: 'CONFLICT' })
    })

    it('deletes an organization with everything below it, in every plugin', async () => {
      const { store } = await auth.$context
      const id = idOf('organization', 1)
      const below = pointersTo('organization')

      await store.transaction(async (tx) => {
        await cascadeDelete(tx, auth.schema, 'organization', [id])
        await tx.delete('organization', [{ field: 'id', value: id }])
      })

      expect(below.length).toBeGreaterThan(8)
      for (const { model, field } of below)
        expect(await engine.adapter.count({ model, where: [{ field, value: id }] }), model).toBe(0)
    })

    it('deletes a user with every row that points at them', async () => {
      const { store } = await auth.$context
      const id = idOf('user', 2)

      await store.transaction(async (tx) => {
        await tx.delete('user', [{ field: 'id', value: id }])
        await cascadeDelete(tx, auth.schema, 'user', [id])
      })

      for (const { model, field } of pointersTo('user'))
        expect(
          await engine.adapter.count({ model, where: [{ field, value: id }] }),
          `${model}.${field}`,
        ).toBe(0)
    })

    it('runs sign-up, an organization and its deletion through the API', async () => {
      // Arrange
      let cookie = ''
      const call = async (path: string, body: Json) => {
        const response = await auth.handler(
          new Request(`${BASE}/api/auth${path}`, {
            method: 'POST',
            headers: { origin: BASE, 'content-type': 'application/json', cookie },
            body: JSON.stringify(body),
          }),
        )
        const set = response.headers.getSetCookie().map((item) => item.split(';')[0])
        if (set.length > 0) cookie = set.join('; ')
        const data = (await response.json()) as Json
        expect(response.status, JSON.stringify(data)).toBe(200)
        return data
      }
      const user = { name: 'Ada', email: 'ada@example.com', password: 'a long enough passphrase' }

      // Act
      await call('/sign-up/email', user)
      const organization = await call('/organization/create', { name: 'Acme', slug: 'acme' })
      const organizationId = String((organization.organization as Json).id)
      const api = auth.api as unknown as Record<string, (input: Json) => Promise<Json>>
      await api.createScimToken?.({ body: { organizationId, name: 'Okta' } })
      const { store } = await auth.$context
      const where = [{ field: 'organizationId', value: organizationId }]
      const before = [await store.count('member', where), await store.count('scimToken', where)]
      await call('/organization/delete', { organizationId })
      const after = [await store.count('member', where), await store.count('scimToken', where)]

      // Assert
      expect(before).toEqual([1, 1])
      expect(after).toEqual([0, 0])
    })
  })
}
