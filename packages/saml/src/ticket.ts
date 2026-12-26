import { type AuthContext, hashToken, seal, unseal } from '@authward/core'
import { samlError } from './errors'
import { randomRelay } from './state'

const PURPOSE = 'saml-ticket'
/** A checked response must be finished within this many milliseconds. */
const TICKET_TTL_MS = 120_000

/** What a checked response says about the user, handed from the response route to the browser. */
export interface SamlResult {
  readonly connectionId: string
  /** The stable user id: the subject attribute or the NameID. */
  readonly subject: string
  readonly email: string | undefined
  readonly name: string | undefined
  /** Only the groups the connection maps, or `null` when none were sent at all. */
  readonly groups: readonly string[] | null
  /** The request this answers, or `undefined` for an IdP-initiated sign-in. */
  readonly inResponseTo: string | undefined
  readonly relay: string | undefined
  /** How the identity provider names the user and this sign-in, for single logout. */
  readonly nameId: string | undefined
  readonly nameIdFormat: string | undefined
  readonly nameQualifier: string | undefined
  readonly spNameQualifier: string | undefined
  readonly sessionIndex: string | undefined
}

interface Ticket extends SamlResult {
  readonly nonce: string
  readonly expiresAt: number
}

const identifier = (connectionId: string) => `saml-ticket:${connectionId}`

/**
 * Seals a checked result into a short-lived ticket that works once. The nonce's hash is
 * stored, so a copied ticket fails after the first use and anyone without the server's
 * key can neither read nor make one.
 */
export async function issueTicket(context: AuthContext, result: SamlResult): Promise<string> {
  const nonce = randomRelay()
  const expiresAt = context.now().getTime() + TICKET_TTL_MS
  await context.store.create('verification', {
    identifier: identifier(result.connectionId),
    valueHash: await hashToken(nonce),
    expiresAt: new Date(expiresAt),
  })
  const ticket: Ticket = { ...result, nonce, expiresAt }
  return seal(context, PURPOSE, JSON.stringify(ticket))
}

/**
 * Opens and uses up a ticket for a connection.
 * @throws AuthwardError SAML_INVALID_RESPONSE when it is broken, for another connection,
 * expired or already used
 */
export async function redeemTicket(
  context: AuthContext,
  connectionId: string,
  sealed: string,
): Promise<SamlResult> {
  const json = await unseal(context, PURPOSE, sealed)
  let ticket: Ticket | null = null
  try {
    ticket = json ? (JSON.parse(json) as Ticket) : null
  } catch {
    ticket = null
  }
  if (!ticket || ticket.connectionId !== connectionId) throw samlError('SAML_INVALID_RESPONSE')
  const deleted = await context.store.deleteMany('verification', [
    { field: 'identifier', value: identifier(connectionId) },
    { field: 'valueHash', value: await hashToken(ticket.nonce) },
  ])
  if (deleted === 0 || ticket.expiresAt <= context.now().getTime())
    throw samlError('SAML_INVALID_RESPONSE')
  const { nonce: _nonce, expiresAt: _expiresAt, ...result } = ticket
  return result
}
