import {
  createEndpoint,
  type Endpoint,
  type EndpointContext,
  requireRecentIdentity,
  requireSession,
  type StandardSchemaV1,
} from '@authward/core'
import type {
  PublicKeyCredentialCreationOptionsJSON,
  RegistrationResponseJSON,
} from '@simplewebauthn/server'
import { z } from 'zod'
import { passkeyError } from './errors'
import {
  checkCreation,
  creationOptions,
  credentialJson,
  handleOf,
  savePasskey,
} from './registration'
import { toPublic, userPasskeys } from './service'
import type { Passkey, ResolvedPasskey } from './types'

/** Query of `GET /passkey/generate-register-options`. */
export interface RegisterOptionsQuery {
  /** Set to `true` to add the passkey automatically, without a prompt. */
  readonly automatic?: 'true' | 'false' | undefined
}

/** Body for `POST /passkey/verify-registration`. */
export interface VerifyRegistrationBody {
  readonly response: RegistrationResponseJSON
  readonly name?: string | undefined
  /** The options were asked for with `automatic=true`. */
  readonly automatic?: boolean | undefined
}

const optionsQuery: StandardSchemaV1<RegisterOptionsQuery> = z.object({
  automatic: z.enum(['true', 'false']).optional(),
})

const verifyBody: StandardSchemaV1<VerifyRegistrationBody> = z.object({
  response: credentialJson<RegistrationResponseJSON>(),
  name: z.string().trim().min(1).max(100).optional(),
  automatic: z.boolean().optional(),
})

/** The passkey registration endpoints. */
export type RegisterEndpoints = {
  readonly generatePasskeyRegistrationOptions: Endpoint<
    '/passkey/generate-register-options',
    'GET',
    undefined,
    typeof optionsQuery,
    PublicKeyCredentialCreationOptionsJSON
  >
  readonly verifyPasskeyRegistration: Endpoint<
    '/passkey/verify-registration',
    'POST',
    typeof verifyBody,
    undefined,
    Passkey
  >
}

/** The user, when they may add a passkey now, with the ones they have. */
async function ownerWithRoom(ctx: EndpointContext, settings: ResolvedPasskey) {
  const current = await requireSession(ctx)
  await requireRecentIdentity(ctx, current)
  const { user } = current
  const existing = await userPasskeys(ctx, user.id)
  if (existing.length >= settings.maxPasskeys) throw passkeyError('TOO_MANY_PASSKEYS')
  return { user, existing, userHandle: handleOf(user.id, existing) }
}

/** Builds the endpoints that add a passkey to the signed-in user. */
export function registerEndpoints(settings: ResolvedPasskey): RegisterEndpoints {
  return {
    /** WebAuthn options for adding a passkey to the signed-in account. */
    generatePasskeyRegistrationOptions: createEndpoint(
      '/passkey/generate-register-options',
      { method: 'GET', query: optionsQuery },
      async (ctx): Promise<PublicKeyCredentialCreationOptionsJSON> => {
        const { user, existing, userHandle } = await ownerWithRoom(ctx, settings)
        const purpose = ctx.query.automatic === 'true' ? 'register-auto' : 'register'
        return creationOptions(ctx, settings, purpose, {
          subject: user.id,
          email: user.email,
          name: user.name,
          userHandle,
          existing,
        })
      },
    ),
    /** Checks the browser's response and saves the new passkey. */
    verifyPasskeyRegistration: createEndpoint(
      '/passkey/verify-registration',
      { method: 'POST', stepUp: true, body: verifyBody },
      async (ctx): Promise<Passkey> => {
        const { user, userHandle } = await ownerWithRoom(ctx, settings)
        const purpose = ctx.body.automatic ? 'register-auto' : 'register'
        const info = await checkCreation(ctx, settings, purpose, user.id, ctx.body.response)
        const owner = { userId: user.id, userHandle, name: ctx.body.name ?? null }
        return toPublic(await savePasskey(ctx, info, owner))
      },
    ),
  }
}
