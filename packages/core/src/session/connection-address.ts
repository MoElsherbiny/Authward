import { isIpAddress } from './ip-address'
import { isPrivateAddress } from './ip-range'

const addresses = new WeakMap<Request, string>()

/**
 * Tells Authward which address opened the connection, for adapters that can see the socket.
 * It is used when no trusted header names the client. Never pass a value read from a header.
 */
export function setConnectionAddress(request: Request, address: string | undefined): void {
  if (address !== undefined && isIpAddress(address)) addresses.set(request, address)
}

/**
 * The address that opened the connection. A private one is most likely a proxy that every
 * user comes through, so it counts as unknown.
 */
export function connectionAddress(request: Request | undefined): string | null {
  const address = request ? addresses.get(request) : undefined
  return address === undefined || isPrivateAddress(address) ? null : address
}
