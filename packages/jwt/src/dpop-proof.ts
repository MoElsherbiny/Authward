import { authUrl, claimOnce, type EndpointContext } from '@authward/core'
import { DPOP_REPLAY_TTL, verifyDpopProof } from './dpop'

/** The key a request proves it holds, `null` without a `DPoP` header, or why it is refused. */
export type DpopKey = { readonly ok: true; readonly key: string | null } | { readonly ok: false }

/**
 * Reads the `DPoP` header of a request to one of this server's routes. A proof counts once:
 * a copy of it is refused (RFC 9449 section 11.1).
 */
export async function readDpopKey(
  ctx: Pick<EndpointContext, 'context' | 'headers' | 'request' | 'method' | 'path'>,
  accessToken?: string,
): Promise<DpopKey> {
  const header = ctx.headers.get('dpop')
  if (header === null) return { ok: true, key: null }
  const proof = await verifyDpopProof({
    proof: header,
    method: ctx.method,
    url: authUrl(ctx, ctx.path),
    now: ctx.context.now(),
    ...(accessToken === undefined ? {} : { accessToken }),
  })
  if (!proof) return { ok: false }
  const id = `${proof.jkt}:${proof.jti}`
  const first = await claimOnce(ctx.context, 'oidc-dpop', id, DPOP_REPLAY_TTL)
  return first ? { ok: true, key: proof.jkt } : { ok: false }
}
