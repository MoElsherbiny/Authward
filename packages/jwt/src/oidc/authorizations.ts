import { type AuthContext, bytesToBase64Url, hashToken, randomBytes } from '@authward/core'
import { withParams } from './redirect-uri'
import type { AuthorizationRow } from './rows'
import { AUTHORIZATIONS } from './schema'

const CODE_LIFETIME = 60
const CONSENT_LIFETIME = 600
// Used rows stay this long after they expire, so a replayed code is still recognised.
const KEEP_USED = 3600

/** A new random secret: 256 bits, base64url. A plain hash of it is safe to store. */
export function newOpaque(): string {
  return bytesToBase64Url(randomBytes(32))
}

/** What a code or consent request is about. */
export interface GrantDraft {
  readonly clientId: string
  readonly userId: string
  readonly sessionId: string
  readonly redirectURI: string
  readonly scopes: readonly string[]
  readonly codeChallenge: string
  readonly resource: string | null
  readonly nonce: string | null
  readonly state: string | null
  /** The key the client promised to prove at the token route (`dpop_jkt`), or `null`. */
  readonly dpopKey: string | null
  readonly authTime: Date
}

async function store(
  context: AuthContext,
  kind: AuthorizationRow['kind'],
  draft: GrantDraft,
): Promise<string> {
  const raw = newOpaque()
  const now = context.now()
  const ends = now.getTime() + (kind === 'code' ? CODE_LIFETIME : CONSENT_LIFETIME) * 1000
  await context.store.deleteMany(AUTHORIZATIONS, [{ field: 'purgeAt', value: now, operator: 'lt' }])
  await context.store.create(AUTHORIZATIONS, {
    ...draft,
    tokenHash: await hashToken(raw),
    kind,
    status: 'pending',
    grantId: newOpaque(),
    expiresAt: new Date(ends),
    purgeAt: new Date(ends + KEEP_USED * 1000),
  })
  return raw
}

/** Stores a consent request and returns its id for the consent page. */
export function createConsentRequest(context: AuthContext, draft: GrantDraft): Promise<string> {
  return store(context, 'consent', draft)
}

/** Stores an authorization code and returns the redirect that carries it. */
export async function issueCode(
  context: AuthContext,
  draft: GrantDraft,
  issuer: string,
): Promise<string> {
  const code = await store(context, 'code', draft)
  return withParams(draft.redirectURI, { code, state: draft.state, iss: issuer })
}

/** The redirect that tells the client the request failed, and its developer why. */
export function errorRedirect(
  target: { readonly redirectURI: string; readonly state: string | null },
  issuer: string,
  error: string,
  description: string | null = null,
): string {
  const { redirectURI, state } = target
  return withParams(redirectURI, { error, error_description: description, state, iss: issuer })
}

/** A stored code or consent request, by its raw value. */
export async function findAuthorization(
  context: AuthContext,
  kind: AuthorizationRow['kind'],
  raw: string,
): Promise<AuthorizationRow | null> {
  if (raw.length === 0 || raw.length > 128) return null
  const row = await context.store.findOne<AuthorizationRow>(AUTHORIZATIONS, [
    { field: 'tokenHash', value: await hashToken(raw) },
  ])
  return row?.kind === kind ? row : null
}

/** Marks a code or consent request used. Only one caller can win: `false` for the rest. */
export async function claimAuthorization(context: AuthContext, id: string): Promise<boolean> {
  const count = await context.store.updateMany(
    AUTHORIZATIONS,
    [
      { field: 'id', value: id },
      { field: 'status', value: 'pending' },
    ],
    { status: 'used' },
  )
  return count === 1
}

/** Records that a code came back a second time, for the first use to see. */
export async function markReplayed(context: AuthContext, id: string): Promise<void> {
  await context.store.updateMany(AUTHORIZATIONS, [{ field: 'id', value: id }], {
    status: 'replayed',
  })
}

/** Whether the code came back a second time, or was taken away, since it was claimed. */
export async function wasReplayed(context: AuthContext, id: string): Promise<boolean> {
  const row = await context.store.findOne<AuthorizationRow>(AUTHORIZATIONS, [
    { field: 'id', value: id },
  ])
  return row?.status !== 'used'
}
