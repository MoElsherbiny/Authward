import type { CliIo } from '../io'

/** A new 32-byte secret, base64url encoded. */
export function createSecret(): string {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url')
}

/** Prints a new secret, ready for your `.env` file. */
export function secretCommand(io: CliIo): number {
  io.out(`AUTH_SECRET=${createSecret()}`)
  // Not on stdout, so `secret >> .env` adds only the variable.
  io.err("Keep it out of git. Authward reads AUTH_SECRET when you don't pass `secret`.")
  return 0
}
