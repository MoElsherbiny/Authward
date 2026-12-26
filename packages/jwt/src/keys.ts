import {
  type AuthContext,
  AuthwardError,
  openColumn,
  type SealedColumn,
  seal,
} from '@authward/core'
import { exportJWK, generateKeyPair, importJWK, type JWK } from 'jose'
import type { JwksRow, JwtAlgorithm, PublicJwk, ResolvedJwt } from './types'

/** The table that holds signing keys. */
export const MODEL = 'jwks'
const PURPOSE = 'jwks'
/** Where private keys are kept, so a secret rotation can move them. */
export const KEY_COLUMN: SealedColumn = { model: MODEL, field: 'privateKey', purpose: PURPOSE }
// Only these members of a public JWK are published, so no private part can leak.
const PUBLIC_MEMBERS = ['kty', 'crv', 'x', 'y', 'n', 'e'] as const
/** A new key is published this long before it signs. `/jwks` may be cached for 5 minutes. */
const PUBLISH_FIRST = 3_600_000
/** How long an opened key is reused. Short, so a key deleted after a leak is soon dropped. */
const REUSE_FOR = 60_000
const MOST_KEYS = 200

/** A key ready to sign with. */
export interface SigningKey {
  readonly kid: string
  readonly alg: JwtAlgorithm
  readonly key: CryptoKey | Uint8Array
}

type Cache = Map<JwtAlgorithm, { readonly key: SigningKey; readonly until: number }>
const caches = new WeakMap<AuthContext, Cache>()
const warned = new WeakSet<AuthContext>()

async function makePair(alg: JwtAlgorithm): Promise<{ publicKey: JWK; privateKey: JWK }> {
  const options =
    alg === 'RS256'
      ? { extractable: true, modulusLength: 2048 }
      : alg === 'EdDSA'
        ? { extractable: true, crv: 'Ed25519' }
        : { extractable: true }
  const pair = await generateKeyPair(alg, options)
  return {
    publicKey: await exportJWK(pair.publicKey),
    privateKey: await exportJWK(pair.privateKey),
  }
}

async function toSigningKey(row: JwksRow, jwk: JWK): Promise<SigningKey> {
  return { kid: row.id, alg: row.alg, key: await importJWK(jwk, row.alg) }
}

function publicPart(jwk: JWK): Record<string, string> {
  const out: Record<string, string> = {}
  for (const member of PUBLIC_MEMBERS) {
    const value = jwk[member]
    if (typeof value === 'string') out[member] = value
  }
  return out
}

async function createKey(
  context: AuthContext,
  settings: ResolvedJwt,
  alg: JwtAlgorithm,
  activeAt: Date,
): Promise<SigningKey> {
  const { publicKey, privateKey } = await makePair(alg)
  const row = await context.store.create<JwksRow>(MODEL, {
    alg,
    publicKey: JSON.stringify(publicPart(publicKey)),
    privateKey: await seal(context, PURPOSE, JSON.stringify(privateKey)),
    createdAt: context.now(),
    activeAt,
    expiresAt: new Date(activeAt.getTime() + settings.rotateEvery * 1000),
  })
  if (!row) throw new AuthwardError('INTERNAL_ERROR', { message: 'jwt: the key was not saved.' })
  await pruneKeys(context, settings)
  return toSigningKey(row, privateKey)
}

const graceStart = (context: AuthContext, settings: ResolvedJwt): Date =>
  new Date(context.now().getTime() - settings.gracePeriod * 1000)

/** Deletes keys whose grace period is over. Tokens they signed have all expired. */
async function pruneKeys(context: AuthContext, settings: ResolvedJwt): Promise<void> {
  const value = graceStart(context, settings)
  await context.store.deleteMany(MODEL, [{ field: 'expiresAt', value, operator: 'lt' }])
}

/** The rows still published, for one algorithm or all, last to sign first. */
async function publishedRows(
  context: AuthContext,
  settings: ResolvedJwt,
  alg?: JwtAlgorithm,
): Promise<JwksRow[]> {
  const rows = await context.store.findMany<JwksRow>(MODEL, {
    where: [
      ...(alg ? [{ field: 'alg', value: alg }] : []),
      { field: 'expiresAt', value: graceStart(context, settings), operator: 'gt' as const },
    ],
    sortBy: { field: 'createdAt', direction: 'desc' },
    limit: MOST_KEYS,
  })
  return rows.sort((a, b) => b.activeAt.getTime() - a.activeAt.getTime())
}

function warnUnreadable(context: AuthContext): void {
  if (warned.has(context)) return
  warned.add(context)
  context.logger.warn(
    'jwt: a signing key was sealed with another secret and is skipped. After a planned ' +
      'rotation, list the old secret in previousSecrets. After a leak, call rotateSigningKeys ' +
      'with revoke. Give each deployment its own database.',
  )
}

/** The key to sign with now, and whether the one after it is already published. */
async function readCurrent(
  context: AuthContext,
  rows: readonly JwksRow[],
): Promise<{ row: JwksRow; jwk: JWK; hasNext: boolean } | null> {
  const now = context.now()
  let hasNext = false
  for (const row of rows) {
    const opened = await openColumn(context, KEY_COLUMN, row)
    if (opened === null) warnUnreadable(context)
    else if (row.activeAt > now) hasNext = true
    else return { row, jwk: JSON.parse(opened) as JWK, hasNext }
  }
  return null
}

/** Publishes the next key, and keeps the current one signing until the next may start. */
async function planNext(
  context: AuthContext,
  settings: ResolvedJwt,
  row: JwksRow,
  startsAt: Date,
): Promise<void> {
  await createKey(context, settings, row.alg, startsAt)
  if (startsAt.getTime() !== row.expiresAt.getTime())
    await context.store.update(MODEL, [{ field: 'id', value: row.id }], { expiresAt: startsAt })
}

/**
 * The key that signs now, for the plugin's algorithm or another. A key sealed with a secret
 * this app doesn't have is skipped. The next key is published an hour before it takes over.
 */
export async function signingKey(
  context: AuthContext,
  settings: ResolvedJwt,
  alg: JwtAlgorithm = settings.algorithm,
): Promise<SigningKey> {
  const now = context.now().getTime()
  const cache: Cache = caches.get(context) ?? new Map()
  caches.set(context, cache)
  const cached = cache.get(alg)
  if (cached && now < cached.until && now >= cached.until - REUSE_FOR) return cached.key
  const current = await readCurrent(context, await publishedRows(context, settings, alg))
  if (current && !current.hasNext && current.row.expiresAt.getTime() - now < PUBLISH_FIRST) {
    const startsAt = Math.max(current.row.expiresAt.getTime(), now + PUBLISH_FIRST)
    await planNext(context, settings, current.row, new Date(startsAt))
  }
  const key = current
    ? await toSigningKey(current.row, current.jwk)
    : await createKey(context, settings, alg, context.now())
  cache.set(alg, { key, until: now + REUSE_FOR })
  return key
}

/**
 * Starts a rotation now. Normally the next key takes over in an hour, so no verifier is caught
 * out. With `revoke`, every key is deleted at once and a new one signs from now on.
 */
export async function rotateKeys(
  context: AuthContext,
  settings: ResolvedJwt,
  revoke: boolean,
): Promise<void> {
  if (revoke) await context.store.deleteMany(MODEL, [])
  caches.delete(context)
  const rows = await publishedRows(context, settings)
  const algorithms = new Set([settings.algorithm, ...rows.map((row) => row.alg)])
  for (const alg of algorithms) {
    const current = await readCurrent(
      context,
      rows.filter((row) => row.alg === alg),
    )
    if (!current) await createKey(context, settings, alg, context.now())
    else if (!current.hasNext) {
      const startsAt = new Date(context.now().getTime() + PUBLISH_FIRST)
      await planNext(context, settings, current.row, startsAt)
    }
  }
}

/** Every key that signs, will sign next, or signed a token that is still valid. */
export async function publicKeys(
  context: AuthContext,
  settings: ResolvedJwt,
): Promise<PublicJwk[]> {
  return (await publishedRows(context, settings)).map((row) => ({
    ...(JSON.parse(row.publicKey) as { kty: string } & Record<string, string>),
    kid: row.id,
    alg: row.alg,
    use: 'sig',
  }))
}
