import {
  type AuthContext,
  createEndpoint,
  type Endpoint,
  emitEvent,
  requireSession,
  type SessionData,
  type StandardSchemaV1,
} from '@authward/core'
import { publicKeys, rotateKeys } from './keys'
import {
  type RotateKeysBody,
  rotateKeysBody,
  type SignBody,
  signBody,
  type VerifyBody,
  verifyBody,
} from './schemas'
import { signToken, verifyToken } from './token'
import type { JwtClaims, PublicJwk, ResolvedJwt } from './types'

type Get<P extends string, R> = Endpoint<P, 'GET', undefined, undefined, R>
type Post<P extends string, B, R> = Endpoint<P, 'POST', StandardSchemaV1<B>, undefined, R, true>

/** Every `jwt` route. */
export type JwtEndpoints = {
  readonly getJwks: Get<'/jwks', { keys: PublicJwk[] }>
  readonly getToken: Get<'/token', { token: string }>
  readonly signJwt: Post<'/jwt/sign', SignBody, { token: string }>
  readonly verifyJwt: Post<'/jwt/verify', VerifyBody, { claims: JwtClaims | null }>
  readonly rotateSigningKeys: Post<'/jwt/rotate-keys', RotateKeysBody, { keys: PublicJwk[] }>
}

type Impersonation = { adminId: string; expiresAt: Date }

/** The admin acting as the user in this session, read from the admin plugin's table. */
export async function actorOf(context: AuthContext, sessionId: string): Promise<string | null> {
  if (!context.schema.impersonation) return null
  const row = await context.store.findOne<Impersonation>('impersonation', [
    { field: 'sessionId', value: sessionId },
  ])
  return row && row.expiresAt.getTime() > context.now().getTime() ? row.adminId : null
}

/** Claims for the signed-in user, with `act` when an admin is acting as them. */
async function sessionClaims(
  context: AuthContext,
  settings: ResolvedJwt,
  data: SessionData,
): Promise<Record<string, unknown>> {
  const claims = { ...(await settings.definePayload(data)) }
  const actor = await actorOf(context, data.session.id)
  if (actor) claims.act = { sub: actor }
  return claims
}

/** The public JWKS, a token for the signed-in user, and server-only sign and verify. */
export function jwtEndpoints(settings: ResolvedJwt): JwtEndpoints {
  return {
    /**
     * The public signing keys (JWKS), so other services can check tokens without calling the auth
     * server.
     */
    getJwks: createEndpoint(
      '/jwks',
      { method: 'GET', cors: true },
      async (ctx): Promise<{ keys: PublicJwk[] }> => {
        ctx.setHeader('cache-control', 'public, max-age=300')
        return { keys: await publicKeys(ctx.context, settings) }
      },
    ),
    /** Returns a short-lived JWT for the signed-in user. */
    getToken: createEndpoint(
      '/token',
      { method: 'GET' },
      async (ctx): Promise<{ token: string }> => {
        const data = await requireSession(ctx)
        ctx.setHeader('cache-control', 'no-store')
        const claims = await sessionClaims(ctx.context, settings, data)
        return { token: await signToken(ctx.context, settings, { subject: data.user.id, claims }) }
      },
    ),
    /** Server only: signs a JWT with the current key. */
    signJwt: createEndpoint(
      '/jwt/sign',
      { method: 'POST', body: signBody, serverOnly: true },
      async (ctx): Promise<{ token: string }> => {
        const { subject, claims, expiresIn } = ctx.body
        const request = {
          subject,
          ...(claims ? { claims } : {}),
          ...(expiresIn ? { expiresIn } : {}),
        }
        return { token: await signToken(ctx.context, settings, request) }
      },
    ),
    /** Server only: checks a JWT and returns its claims, or null. */
    verifyJwt: createEndpoint(
      '/jwt/verify',
      { method: 'POST', body: verifyBody, serverOnly: true },
      async (ctx): Promise<{ claims: JwtClaims | null }> => ({
        claims: await verifyToken(
          ctx.context,
          settings,
          ctx.body.token,
          ctx.body.typ ? { typ: ctx.body.typ } : undefined,
        ),
      }),
    ),
    /**
     * Server only: starts a key rotation now. The next key is published for an hour before it
     * signs. With `revoke: true`, after a leak, every old key is deleted at once.
     */
    rotateSigningKeys: createEndpoint(
      '/jwt/rotate-keys',
      { method: 'POST', body: rotateKeysBody, serverOnly: true },
      async (ctx): Promise<{ keys: PublicJwk[] }> => {
        const revoke = ctx.body.revoke === true
        await rotateKeys(ctx.context, settings, revoke)
        await emitEvent(ctx, { type: 'jwt.keys-rotated', userId: null, detail: { revoke } })
        return { keys: await publicKeys(ctx.context, settings) }
      },
    ),
  }
}
