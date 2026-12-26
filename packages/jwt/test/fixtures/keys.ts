import { exportJWK, generateKeyPair, SignJWT } from 'jose'
import { base64Url } from './harness'

/** A key pair of a client, to sign DPoP proofs or client assertions with. */
export async function clientKey() {
  const pair = await generateKeyPair('ES256', { extractable: true })
  const jwk = await exportJWK(pair.publicKey)
  return {
    jwks: { keys: [{ ...jwk, kty: 'EC' as const, alg: 'ES256' }] },
    /** A DPoP proof for one request. */
    proof: async (
      method: string,
      url: string,
      accessToken?: string,
      iat = Math.floor(Date.now() / 1000),
    ) => {
      const digest = await crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode(accessToken ?? ''),
      )
      const ath = base64Url(new Uint8Array(digest))
      return new SignJWT({ htm: method, htu: url, ...(accessToken ? { ath } : {}) })
        .setProtectedHeader({ alg: 'ES256', typ: 'dpop+jwt', jwk })
        .setIssuedAt(iat)
        .setJti(crypto.randomUUID())
        .sign(pair.privateKey)
    },
    /** A `private_key_jwt` assertion. */
    assertion: (clientId: string, audience: string, expires = '2m') =>
      new SignJWT({})
        .setProtectedHeader({ alg: 'ES256' })
        .setIssuer(clientId)
        .setSubject(clientId)
        .setAudience(audience)
        .setJti(crypto.randomUUID())
        .setIssuedAt()
        .setExpirationTime(expires)
        .sign(pair.privateKey),
  }
}
