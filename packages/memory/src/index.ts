/**
 * @authward/memory: an in-memory database adapter and secondary storage for tests,
 * demos and prototypes.
 * @packageDocumentation
 */
export {
  type MemoryAdapter,
  type MemoryAdapterOptions,
  type MemoryTables,
  memoryAdapter,
} from './memory-adapter'
export { type MemoryStorage, type MemoryStorageOptions, memoryStorage } from './memory-storage'
export { compareRows, matchesWhere } from './where'
