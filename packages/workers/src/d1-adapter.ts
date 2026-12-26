import { type KyselyAdapter, kyselyAdapter } from '@authward/kysely'
import { Kysely } from 'kysely'
import type { D1DatabaseLike } from './bindings'
import { D1Dialect } from './d1-dialect'

/**
 * The Authward adapter for a Cloudflare D1 database. D1 has no interactive
 * transactions, so each step runs on its own. Create the tables with the SQL from
 * `npx @authward/cli generate --adapter sql --provider sqlite` and `wrangler d1 migrations apply`.
 * @example
 * const auth = createAuth({ database: d1Adapter(env.DB) })
 */
export function d1Adapter(database: D1DatabaseLike): KyselyAdapter {
  const db = new Kysely<Record<string, never>>({ dialect: new D1Dialect(database) })
  return kyselyAdapter(db, { type: 'sqlite', transactions: false })
}
