const ALPHABET = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'

/** Returns `length` cryptographically secure random bytes. */
export function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(length)
  crypto.getRandomValues(bytes)
  return bytes
}

/**
 * Returns a random string from an alphabet, with no modulo bias.
 * @param length how many characters to return
 * @param alphabet the characters to draw from, 2 to 256 of them
 */
export function randomString(length: number, alphabet: string = ALPHABET): string {
  if (alphabet.length < 2 || alphabet.length > 256) {
    throw new RangeError('The alphabet must have between 2 and 256 characters.')
  }
  // Reject bytes above the largest multiple of the alphabet size to avoid bias.
  const limit = 256 - (256 % alphabet.length)
  let result = ''
  while (result.length < length) {
    for (const byte of randomBytes(length * 2)) {
      if (byte < limit) result += alphabet[byte % alphabet.length]
      if (result.length === length) break
    }
  }
  return result
}

/**
 * How new record ids are made. `serial` (or `false`) leaves ids to the database, which
 * then uses auto-increment numbers. Ids always reach your code as strings.
 */
export type IdStrategy = 'random' | 'uuid' | 'serial' | false | (() => string)

/** Who makes ids under a strategy: `serial` for the database, `string` for Authward. */
export function idKindOf(strategy: IdStrategy | undefined): 'serial' | 'string' {
  return strategy === false || strategy === 'serial' ? 'serial' : 'string'
}

/**
 * Builds the id generator for a strategy.
 * @returns a function that makes an id, or `undefined` when the database assigns ids
 */
export function createIdGenerator(strategy: IdStrategy): (() => string) | undefined {
  if (idKindOf(strategy) === 'serial') return undefined
  if (strategy === 'uuid') return () => crypto.randomUUID()
  if (strategy === 'random') return () => randomString(32)
  return typeof strategy === 'function' ? strategy : undefined
}
