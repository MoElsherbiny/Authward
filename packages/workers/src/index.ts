/**
 * @authward/workers: run Authward on Cloudflare Workers, with a D1 adapter, KV
 * sessions and Durable Object storage and rate limits.
 * @packageDocumentation
 */
export { CLOUDFLARE_IP_HEADERS, workersAuth } from './auth-for'
export type {
  D1DatabaseLike,
  D1ResultLike,
  D1StatementLike,
  DurableObjectNamespaceLike,
  DurableObjectStateLike,
  DurableObjectStorageLike,
  DurableObjectStubLike,
  KVNamespaceLike,
} from './bindings'
export { d1Adapter } from './d1-adapter'
export { D1Dialect } from './d1-dialect'
export { KV_MIN_TTL, type KvStorageOptions, kvStorage } from './kv-storage'
export {
  type DurableObjectStoreOptions,
  durableObjectRateLimit,
  durableObjectStorage,
} from './store-client'
export { AuthwardStore } from './store-object'
