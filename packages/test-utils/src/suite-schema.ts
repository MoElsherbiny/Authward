import {
  type AdapterSetup,
  coreSchema,
  customiseSchema,
  type ModelDefinition,
  type TableDefinition,
  toTables,
} from '@authward/core'

/** The plugin schema for the suite's timestamp-less `suite_item` model. */
export const suiteItemSchema: Readonly<Record<string, ModelDefinition>> = {
  item: {
    modelName: 'suite_item',
    uniques: [['realm', 'slot']],
    indexes: [['active', 'happenedAt']],
    fields: {
      label: { type: 'string' },
      code: { type: 'string', unique: true },
      score: { type: 'number' },
      active: { type: 'boolean' },
      happenedAt: { type: 'date', fieldName: 'happened_at' },
      data: { type: 'json', required: false },
      note: { type: 'string', required: false },
      realm: { type: 'string', required: false },
      slot: { type: 'number', required: false },
      tries: { type: 'number', required: false },
      hits: { type: 'number', defaultValue: 0 },
      tier: { type: 'string', defaultValue: "it's free" },
      ownerId: {
        type: 'string',
        required: false,
        fieldName: 'owner_id',
        references: { model: 'user', field: 'id', onDelete: 'cascade' },
      },
    },
  },
}

/**
 * The tables the adapter suite runs against: the four core tables plus `suite_item`,
 * which has one column of every type, a unique column, a unique pair, an index on two columns,
 * optional columns, fixed defaults, a column renamed in the database and a reference to `user`.
 */
export const suiteTables: readonly TableDefinition[] = toTables(
  customiseSchema(coreSchema, {
    plugins: [{ source: 'adapter-suite', schema: suiteItemSchema }],
  }),
)

/** The setup the suite gives an adapter, for the chosen id kind. */
export function suiteSetup(ids: AdapterSetup['ids']): AdapterSetup {
  return { tables: suiteTables, ids }
}

/** The name of the suite's own table. */
export const ITEM = 'suite_item'

let counter = 0

/** A valid `suite_item` row. Each call gets a fresh unique `code`. */
export function item(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  counter += 1
  return {
    label: `item ${counter}`,
    code: `code-${counter}`,
    score: counter,
    active: true,
    happened_at: new Date(Date.UTC(2026, 0, counter, 12)),
    data: null,
    note: null,
    hits: 0,
    tier: 'free',
    ...overrides,
  }
}
