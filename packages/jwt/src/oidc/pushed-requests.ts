import { type AuthContext, hashToken } from '@authward/core'
import { newOpaque } from './authorizations'
import type { AuthorizeFields } from './authorize-fields'
import { PUSHED_REQUESTS } from './schema'

const PREFIX = 'urn:ietf:params:oauth:request_uri:'
/** Seconds a pushed request works. Long enough for the user to sign in on the way. */
export const PUSHED_LIFETIME = 600

type PushedRow = {
  readonly id: string
  readonly clientId: string
  readonly params: AuthorizeFields
  readonly expiresAt: Date
}

/** Whether a `request_uri` is one this server gave out, not a link to somewhere else. */
export function isPushedUri(uri: string): boolean {
  return uri.startsWith(PREFIX) && uri.length < 200
}

/** Stores the parameters of a pushed request and returns the `request_uri` for them. */
export async function pushRequest(
  context: AuthContext,
  clientId: string,
  params: AuthorizeFields,
): Promise<string> {
  const uri = `${PREFIX}${newOpaque()}`
  const now = context.now().getTime()
  await context.store.create(PUSHED_REQUESTS, {
    uriHash: await hashToken(uri),
    clientId,
    params,
    expiresAt: new Date(now + PUSHED_LIFETIME * 1000),
  })
  return uri
}

/** The parameters behind a `request_uri`, for the client that pushed them only. */
export async function readPushedRequest(
  context: AuthContext,
  uri: string,
  clientId: string,
): Promise<AuthorizeFields | null> {
  const row = await context.store.findOne<PushedRow>(PUSHED_REQUESTS, [
    { field: 'uriHash', value: await hashToken(uri) },
  ])
  if (!row || row.clientId !== clientId || row.expiresAt <= context.now()) return null
  return row.params
}

/**
 * Atomically consumes a live `request_uri` for `clientId` via conditional `deleteMany`.
 * Returns `true` for the single winner only, preventing concurrent PAR double-redemption.
 */
export async function consumePushedRequest(
  context: AuthContext,
  uri: string,
  clientId: string,
): Promise<boolean> {
  const deleted = await context.store.deleteMany(PUSHED_REQUESTS, [
    { field: 'uriHash', value: await hashToken(uri) },
    { field: 'clientId', value: clientId },
    { field: 'expiresAt', value: context.now(), operator: 'gt' },
  ])
  return deleted === 1
}

/** Uses up a `request_uri`, once a terminal error response is sent back to the client. */
export async function dropPushedRequest(context: AuthContext, uri: string): Promise<void> {
  await context.store.deleteMany(PUSHED_REQUESTS, [
    { field: 'uriHash', value: await hashToken(uri) },
  ])
}
