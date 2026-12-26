import type { ScryptParams } from './scrypt'

type Callback = (error: Error | null, key: Uint8Array) => void
type NodeScrypt = (
  password: Uint8Array,
  salt: Uint8Array,
  keylen: number,
  options: { N: number; r: number; p: number; maxmem: number },
  callback: Callback,
) => void

interface BuiltinHost {
  readonly process?: { readonly getBuiltinModule?: (id: string) => unknown }
}

let cached: NodeScrypt | null | undefined

/**
 * The runtime's own scrypt, when it has one: Node.js 22.3 and later, Bun, Deno and Workers with
 * Node.js compatibility. It is found at run time through the getBuiltinModule hook, so this file
 * imports nothing from Node and still runs in browsers and edge runtimes, which get `undefined`.
 */
export function findNativeScrypt(): NodeScrypt | undefined {
  if (cached !== undefined) return cached ?? undefined
  try {
    const host = globalThis as BuiltinHost
    const mod = host.process?.getBuiltinModule?.('node:crypto') as { scrypt?: unknown } | undefined
    cached = typeof mod?.scrypt === 'function' ? (mod.scrypt as NodeScrypt) : null
  } catch {
    cached = null
  }
  return cached ?? undefined
}

/** Runs the native scrypt off the main thread. Rejects if the runtime refuses the settings. */
export function nativeScrypt(
  run: NodeScrypt,
  password: Uint8Array,
  salt: Uint8Array,
  { N, r, p, dkLen }: ScryptParams,
  maxmem: number,
): Promise<Uint8Array<ArrayBuffer>> {
  return new Promise((resolve, reject) => {
    run(password, salt, dkLen, { N, r, p, maxmem }, (error, key) => {
      if (error) reject(error)
      else resolve(new Uint8Array(key))
    })
  })
}
