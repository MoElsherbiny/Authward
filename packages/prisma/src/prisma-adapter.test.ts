import type { AdapterSetup, Row } from '@authward/core'
import { describe, expect, it, vi } from 'vitest'
import { prismaAdapter } from './prisma-adapter'

const CUSTOM_SETUP: AdapterSetup = {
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

function makeDelegate(overrides: Record<string, unknown> = {}) {
  return {
    create: vi.fn(async ({ data }: { data: Row }) => data),
    findFirst: vi.fn(async () => null),
    findMany: vi.fn(async () => []),
    update: vi.fn(async ({ data }: { data: Row }) => data),
    updateMany: vi.fn(async () => ({ count: 0 })),
    delete: vi.fn(async () => ({})),
    deleteMany: vi.fn(async () => ({ count: 0 })),
    count: vi.fn(async () => 0),
    ...overrides,
  }
}

describe('prismaAdapter', () => {
  it('uses the table primary key column instead of hardcoded id and updates atomically', async () => {
    // Arrange
    const delegate = makeDelegate({
      findFirst: vi
        .fn()
        .mockResolvedValueOnce({ widget_id: 'w1' })
        .mockResolvedValueOnce({ widget_id: 'w1', version: 2, label: 'new' }),
      updateMany: vi.fn(async () => ({ count: 1 })),
    })
    const adapter = prismaAdapter({ widget: delegate })
    adapter.setup?.(CUSTOM_SETUP)

    // Act
    const updated = await adapter.update({
      model: 'widget',
      where: [{ field: 'version', value: 1 }],
      update: { version: 2, label: 'new' },
    })

    // Assert
    expect(delegate.findFirst).toHaveBeenNthCalledWith(1, {
      where: { version: 1 },
      select: { widget_id: true },
    })
    expect(delegate.updateMany).toHaveBeenCalledWith({
      where: { AND: [{ widget_id: 'w1' }, { version: 1 }] },
      data: { version: 2, label: 'new' },
    })
    expect(updated).toEqual({ widget_id: 'w1', version: 2, label: 'new' })
  })

  it('returns null when atomic updateMany affects 0 rows', async () => {
    // Arrange
    const delegate = makeDelegate({
      findFirst: vi.fn().mockResolvedValueOnce({ widget_id: 'w1' }),
      updateMany: vi.fn(async () => ({ count: 0 })),
    })
    const adapter = prismaAdapter({ widget: delegate })
    adapter.setup?.(CUSTOM_SETUP)

    // Act
    const updated = await adapter.update({
      model: 'widget',
      where: [{ field: 'version', value: 1 }],
      update: { version: 2 },
    })

    // Assert
    expect(updated).toBeNull()
    expect(delegate.findFirst).toHaveBeenCalledTimes(1)
  })

  it('catches P2025 in delete and update while rethrowing other errors', async () => {
    // Arrange
    const p2025 = Object.assign(new Error('Record not found'), { code: 'P2025' })
    const boom = Object.assign(new Error('Connection lost'), { code: 'P1001' })
    const delegate = makeDelegate({
      findFirst: vi.fn(async () => ({ widget_id: 'w1' })),
      deleteMany: vi.fn().mockRejectedValueOnce(p2025).mockRejectedValueOnce(boom),
      updateMany: vi.fn().mockRejectedValueOnce(p2025),
    })
    const adapter = prismaAdapter({ widget: delegate })
    adapter.setup?.(CUSTOM_SETUP)

    // Act & Assert
    await expect(
      adapter.delete({ model: 'widget', where: [{ field: 'widget_id', value: 'w1' }] }),
    ).resolves.toBeUndefined()
    await expect(
      adapter.delete({ model: 'widget', where: [{ field: 'widget_id', value: 'w1' }] }),
    ).rejects.toBe(boom)
    await expect(
      adapter.update({
        model: 'widget',
        where: [{ field: 'widget_id', value: 'w1' }],
        update: { label: 'x' },
      }),
    ).resolves.toBeNull()
  })

  it('only attaches transaction when client.$transaction is a function', () => {
    // Arrange
    const withoutTx = prismaAdapter({ widget: makeDelegate() })
    const withTx = prismaAdapter({
      widget: makeDelegate(),
      $transaction: async <R>(run: (tx: unknown) => Promise<R>) => run({ widget: makeDelegate() }),
    })

    // Act
    withoutTx.setup?.(CUSTOM_SETUP)
    withTx.setup?.(CUSTOM_SETUP)

    // Assert
    expect(withoutTx.transaction).toBeUndefined()
    expect(typeof withTx.transaction).toBe('function')
  })
})
