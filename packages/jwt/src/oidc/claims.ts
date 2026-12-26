import { type AuthContext, mayHoldSession } from '@authward/core'

/** The user fields the provider reads. */
export type OidcUser = {
  readonly id: string
  readonly name: string
  readonly email: string
  readonly emailVerified: boolean
  readonly image?: string | null
  readonly updatedAt?: Date
  readonly banned?: boolean | null
  readonly banExpires?: Date | null
}

/**
 * The user, when they still exist, are not banned and were not turned off by a directory.
 * Tokens are never issued otherwise.
 */
export async function activeUser(context: AuthContext, userId: string): Promise<OidcUser | null> {
  const user = await context.store.findOne<OidcUser>('user', [{ field: 'id', value: userId }])
  if (!user || !(await mayHoldSession({ context }, userId))) return null
  if (user.banned !== true) return user
  const ends = user.banExpires instanceof Date ? user.banExpires.getTime() : null
  return ends !== null && ends <= context.now().getTime() ? user : null
}

/** The standard claims each scope unlocks (OpenID Connect Core §5.4). */
export function scopeClaims(user: OidcUser, scopes: readonly string[]): Record<string, unknown> {
  const claims: Record<string, unknown> = {}
  if (scopes.includes('profile')) {
    claims.name = user.name
    if (user.image) claims.picture = user.image
    if (user.updatedAt instanceof Date)
      claims.updated_at = Math.floor(user.updatedAt.getTime() / 1000)
  }
  if (scopes.includes('email')) {
    claims.email = user.email
    claims.email_verified = user.emailVerified
  }
  return claims
}

/** Every claim the provider can give out, for the discovery document. */
export const CLAIMS_SUPPORTED: readonly string[] = [
  'sub',
  'iss',
  'aud',
  'exp',
  'iat',
  'auth_time',
  'acr',
  'amr',
  'sid',
  'nonce',
  'azp',
  'name',
  'picture',
  'updated_at',
  'email',
  'email_verified',
]
