/** The storage contract for adapters and plugins. Re-exported from the package root. */

export type {
  Adapter,
  AdapterSetup,
  FindManyArgs,
  Row,
  SortBy,
  Where,
  WhereOperator,
} from './storage/adapter'
export { cascadeDelete } from './storage/cascade'
export type { AdapterCapabilities } from './storage/convert-values'
export {
  type AdapterDriver,
  type CreateAdapterConfig,
  createAdapter,
  type DriverFindMany,
  type DriverQuery,
} from './storage/create-adapter'
export type { DataStore } from './storage/data-store'
export {
  type KeyedColumn,
  openColumn,
  type SealContext,
  type SealedColumn,
} from './storage/sealed-column'
export { isSecondaryStorage, type SecondaryStorage } from './storage/secondary-storage'
export { isUniqueViolation } from './storage/unique-violation'
