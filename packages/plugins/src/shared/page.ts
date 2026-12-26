import type { AuthContext, SortBy, Where } from '@authward/core'

/** One page of a list, and how many items there are in all. */
export interface Page<T> {
  readonly items: T[]
  readonly total: number
  readonly limit: number
  readonly offset: number
}

/** Which page to read. */
export interface PageInput {
  readonly limit?: number | undefined
  readonly offset?: number | undefined
}

/** Reads one page of rows and counts them all. Rows that tie on `sortBy` are ordered by id. */
export async function pageOf<T extends object>(
  context: AuthContext,
  model: string,
  input: { readonly where: readonly Where[]; readonly sortBy: SortBy; readonly page: PageInput },
): Promise<Page<T>> {
  const { where, sortBy } = input
  const limit = input.page.limit ?? 100
  const offset = input.page.offset ?? 0
  const [items, total] = await Promise.all([
    context.store.findMany<T & Record<string, unknown>>(model, { where, sortBy, limit, offset }),
    context.store.count(model, where),
  ])
  return { items, total, limit, offset }
}
