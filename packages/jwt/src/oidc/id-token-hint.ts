import type { AuthContext } from '@authward/core'
import { createLocalJWKSet, decodeJwt, jwtVerify } from 'jose'
import { publicKeys } from '../keys'
import { issuerOf } from '../settings'
import type { ResolvedJwt } from '../types'

/** Who an ID token was about, and for which client and session. */
export interface IdTokenHint {
  readonly sub: string
  readonly clientId: string
  readonly sid: string | null
}

/**
 * Reads an ID token this provider signed. An expired one still counts, as the specs ask: it
 * only says who the client thinks is signed in, and gives access to nothing.
 */
export async function readIdTokenHint(
  context: AuthContext,
  jwt: ResolvedJwt,
  token: string,
): Promise<IdTokenHint | null> {
  try {
    const { iat } = decodeJwt(token)
    const keys = await publicKeys(context, jwt)
    const { payload } = await jwtVerify(token, createLocalJWKSet({ keys: [...keys] }), {
      issuer: issuerOf(jwt, context),
      typ: 'JWT',
      algorithms: [...new Set(keys.map((key) => key.alg))],
      currentDate: new Date((iat ?? 0) * 1000),
    })
    const { sub, aud, azp, sid } = payload
    // `azp` is set on ID tokens only, so a session token from GET /token is not taken.
    if (typeof sub !== 'string' || typeof aud !== 'string' || azp !== aud) return null
    return { sub, clientId: aud, sid: typeof sid === 'string' ? sid : null }
  } catch {
    return null
  }
}
