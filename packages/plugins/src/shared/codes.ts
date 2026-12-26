/** A uniform random index below `size`, without modulo bias. */
export function randomIndex(size: number): number {
  const limit = 256 - (256 % size)
  const byte = new Uint8Array(1)
  do crypto.getRandomValues(byte)
  while ((byte[0] as number) >= limit)
  return (byte[0] as number) % size
}

/** A random numeric code, such as `482913`. */
export function randomDigits(length: number): string {
  let out = ''
  for (let i = 0; i < length; i++) out += String(randomIndex(10))
  return out
}
