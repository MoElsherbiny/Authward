# Build an adapter

An adapter connects Authward to a database. Write one when none of the
[built-in adapters](../api/adapters.md) fits yours. `createAdapter` from `@authward/core` does
the shared work, so your driver only runs simple queries:

- converts dates, booleans and JSON when the database can't store them,
- maps field names to your column names and back,
- makes ids, or lets the database make them (`serial`),
- turns unique-constraint errors into a clear `AuthwardError`,
- runs work in a transaction, or one step at a time when the driver has none.

## Write the driver

`MyDb` and everything called on `db` stand for your own database client:

```ts
import { createAdapter, type AdapterDriver } from '@authward/core'

export const myAdapter = (db: MyDb) =>
  createAdapter({
    id: 'my-db',
    capabilities: { dates: true, booleans: true, json: false },
    isUniqueViolation: (error) => isMyDbUniqueError(error),
    driver: (setup): AdapterDriver => ({
      create: ({ table, data }) => db.insert(table.name, data),
      findOne: ({ table, where }) => db.first(table.name, toFilter(where)),
      findMany: ({ table, where, limit, offset, sortBy }) => db.list(/* ... */),
      update: ({ table, where, update }) => db.updateFirst(/* ... */),
      updateMany: ({ table, where, update }) => db.updateAll(/* ... */),
      delete: ({ table, where }) => db.deleteFirst(/* ... */),
      deleteMany: ({ table, where }) => db.deleteAll(/* ... */),
      count: ({ table, where }) => db.count(/* ... */),
      transaction: (run) => db.transaction((tx) => run(driverFor(tx))),
    }),
  })
```

Each `capabilities` entry says the database stores that kind of value itself. Otherwise dates arrive
as ISO 8601 text, booleans as `1` and `0`, and JSON as text. Leave `transaction` out when the
database has none.

The driver receives table and column names exactly as they are in the database
(`table.name`, `column.name`), and rows keyed by column name.

## Rules

- Always bind values as parameters. Never build a query from strings.
- Support every `where` operator: `eq`, `ne`, `lt`, `lte`, `gt`, `gte`, `in`, `not_in`,
  `contains`, `starts_with` and `ends_with`, joined with `AND` or `OR` from left to right.
- `ne` and `not_in` also match `null`.
- `contains`, `starts_with` and `ends_with` treat `%` and `_` as plain characters.
- Compare text exactly, with letter case and accents.
- Order rows that tie by `id`, and order by `id` when only `limit` or `offset` is given.
- Create every key that `tableKeys(table)` lists, the ones on several columns too. A unique key
  with an empty column clashes with nothing.
- Add `increment` when your database can add to a number in one statement. An empty column
  counts as 0. Without it, Authward retries a compare-and-set.

## Test it

The shared suite in `@authward/test-utils` runs in [Vitest](https://vitest.dev). It creates, reads,
updates and deletes rows, checks every operator, exact text, sorting and paging, unique columns and
pairs, parallel counts and transactions. An adapter is ready when it passes.

```sh
pnpm add -D @authward/test-utils vitest
```

```ts
import { runAdapterSuite } from '@authward/test-utils'

runAdapterSuite({
  name: 'my-db',
  make: async (setup) => {
    await createTables(setup.tables)
    return myAdapter(db)
  },
  close: () => db.close(),
})
```

Run it again with `ids: 'serial'` if your database can make ids. Pass `transactions: false`
if your database has no transactions; the suite then skips the rollback check.
