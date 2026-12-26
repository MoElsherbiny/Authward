import { type AdapterSetup, AuthwardError, type Row } from '@authward/core'
import { describe, expect, it, vi } from 'vitest'
import { escapesText, exactText } from './exact-text'
import { prismaAdapter } from './prisma-adapter'

const SETUP: AdapterSetup = {
  ids: 'string',
  tables: [
    {
      name: 'widget',
      model: 'widget',
      columns: [
        {
          name: 'widget_id',
          field: 'widgetId',
          type: 'string',
          primaryKey: true,
          isId: true,
          required: true,
          unique: true,
          index: false,
        },
        {
          name: 'version',
          field: 'version',
          type: 'number',
          primaryKey: false,
          isId: false,
          required: true,
          unique: false,
          index: false,
        },
        {
          name: 'label',
          field: 'label',
          type: 'string',
          primaryKey: false,
          isId: false,
          required: true,
          unique: false,
          index: false,
        },
      ],
    },
  ],
}

const table = SETUP.tables[0]
if (!table) throw new Error('Missing widget table')

function makeDelegate(overrides: Record<string, unknown> = {}) {
  return {
    create: vi.fn(async ({ data }: { data: Row }) => data),
    findFirst: vi.fn(async () => null),
    findMany: vi.fn(async () => []),
    updateMany: vi.fn(async () => ({ count: 0 })),
    delete: vi.fn(async () => ({})),
    deleteMany: vi.fn(async () => ({ count: 0 })),
    count: vi.fn(async () => 0),
    ...overrides,
  }
}

describe('@authward/prisma security & lifecycle hardening', () => {
  it('fails closed in escapesText when provider is undefined, sqlite, or sqlserver', () => {
    expect(escapesText(undefined)).toBe(false)
    expect(escapesText('sqlite')).toBe(false)
    expect(escapesText('sqlserver')).toBe(false)
    expect(escapesText('postgresql')).toBe(true)
    expect(escapesText('mysql')).toBe(true)
    expect(escapesText('cockroachdb')).toBe(true)
  })

  it('paginates exactText scans with take and fails closed when scan exceeds safe cap', async () => {
    const pages: Array<{ take?: number; skip?: number }> = []
    const findMany = vi.fn(async (args: { take?: number; skip?: number }) => {
      pages.push({
        ...(args.take === undefined ? {} : { take: args.take }),
        ...(args.skip === undefined ? {} : { skip: args.skip }),
      })
      const size = args.take ?? 1000
      return Array.from({ length: size }, (_, i) => ({
        widget_id: `w-${(args.skip ?? 0) + i}`,
        label: '50%_off',
      }))
    })
    const delegate = makeDelegate({ findMany })

    await expect(
      exactText(table, [{ field: 'label', operator: 'contains', value: '50%_' }], () => delegate),
    ).rejects.toBeInstanceOf(AuthwardError)

    expect(pages.length).toBeGreaterThan(1)
    expect(pages[0]?.take).toBeDefined()
    expect(pages[0]?.take).toBeLessThanOrEqual(500)
  })

  it('chunks large exactText match sets so no IN clause exceeds safe parameter limits', async () => {
    const rows = Array.from({ length: 1200 }, (_, i) => ({
      widget_id: `id-${String(i).padStart(4, '0')}`,
      label: '50%_match',
    }))
    const inSizes: number[] = []
    const delegate = makeDelegate({
      findMany: vi.fn(async (args: { skip?: number; take?: number }) => {
        const start = args.skip ?? 0
        const end = args.take === undefined ? rows.length : start + args.take
        return rows.slice(start, end)
      }),
      count: vi.fn(async (args: { where?: Record<string, unknown> }) => {
        const clause = args.where?.widget_id as { in?: unknown[] } | undefined
        const ids = clause?.in ?? []
        inSizes.push(ids.length)
        return ids.length
      }),
    })
    const adapter = prismaAdapter({ widget: delegate }, { provider: 'sqlite' })
    adapter.setup?.(SETUP)

    const total = await adapter.count({
      model: 'widget',
      where: [{ field: 'label', operator: 'contains', value: '50%_' }],
    })

    expect(total).toBe(1200)
    expect(inSizes.length).toBeGreaterThan(1)
    expect(Math.max(...inSizes)).toBeLessThanOrEqual(500)
  })

  it('re-applies full where predicate atomically in delete() via deleteMany', async () => {
    const delegate = makeDelegate({
      findFirst: vi.fn(async () => ({ widget_id: 'w1' })),
      deleteMany: vi.fn(async () => ({ count: 1 })),
    })
    const adapter = prismaAdapter({ widget: delegate }, { provider: 'postgresql' })
    adapter.setup?.(SETUP)

    await adapter.delete({
      model: 'widget',
      where: [{ field: 'version', value: 1 }],
    })

    expect(delegate.delete).not.toHaveBeenCalled()
    expect(delegate.deleteMany).toHaveBeenCalledWith({
      where: { AND: [{ widget_id: 'w1' }, { version: 1 }] },
    })
  })

  it('wires close() to prisma.$disconnect() and omits close() inside transactions', async () => {
    const disconnect = vi.fn(async () => undefined)
    const client = {
      widget: makeDelegate(),
      $disconnect: disconnect,
      $transaction: async <R>(run: (tx: unknown) => Promise<R>) =>
        run({ widget: makeDelegate(), $disconnect: disconnect }),
    }
    const adapter = prismaAdapter(client, { provider: 'postgresql' })
    adapter.setup?.(SETUP)

    let txHasClose = true
    await adapter.transaction?.(async (tx) => {
      txHasClose = tx.close !== undefined
    })
    await adapter.close?.()

    expect(txHasClose).toBe(false)
    expect(disconnect).toHaveBeenCalledTimes(1)

    const noDisconnect = prismaAdapter({ widget: makeDelegate() }, { provider: 'postgresql' })
    noDisconnect.setup?.(SETUP)
    expect(noDisconnect.close).toBeUndefined()
  })
})
