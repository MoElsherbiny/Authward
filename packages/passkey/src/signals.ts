import { createEndpoint, type Endpoint, requireSession } from '@authward/core'
import { handleOf } from './registration'
import { relyingParty, userPasskeys } from './service'
import type { ResolvedPasskey } from './types'

/** What the browser needs to bring password managers up to date with the account. */
export interface PasskeySignalData {
  readonly rpId: string
  /** The user handle inside the user's passkeys, base64url. */
  readonly userId: string
  readonly userName: string
  readonly displayName: string
  readonly passkeys: readonly { readonly id: string; readonly credentialId: string }[]
}

/** The endpoints that tell browsers about passkeys. */
export type SignalEndpoints = {
  readonly passkeySignalData: Endpoint<
    '/passkey/signal-data',
    'GET',
    undefined,
    undefined,
    PasskeySignalData
  >
  readonly passkeyRelatedOrigins: Endpoint<
    '/passkey/related-origins',
    'GET',
    undefined,
    undefined,
    { origins: string[] }
  >
}

/** Builds the endpoints that tell browsers about passkeys. */
export function signalEndpoints(settings: ResolvedPasskey): SignalEndpoints {
  return {
    /** The signed-in user's passkeys and names, for the browser's Signal API. */
    passkeySignalData: createEndpoint(
      '/passkey/signal-data',
      { method: 'GET' },
      async (ctx): Promise<PasskeySignalData> => {
        const { user } = await requireSession(ctx)
        const rows = await userPasskeys(ctx, user.id)
        return {
          rpId: relyingParty(ctx, settings).id,
          userId: handleOf(user.id, rows),
          userName: user.email,
          displayName: user.name || user.email,
          passkeys: rows.map(({ id, credentialId }) => ({ id, credentialId })),
        }
      },
    ),
    /**
     * The sites that may use these passkeys. Serve the same JSON at `/.well-known/webauthn` on
     * the `rpID` domain, where browsers look for it.
     */
    passkeyRelatedOrigins: createEndpoint(
      '/passkey/related-origins',
      { method: 'GET' },
      async (ctx): Promise<{ origins: string[] }> => ({
        origins: relyingParty(ctx, settings).origins.filter((origin) => /^https?:/.test(origin)),
      }),
    ),
  }
}
