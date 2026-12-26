import {
  challengeUrl,
  checkCallbackURL,
  completeSignIn,
  type EndpointContext,
  emitEvent,
  type OAuthProvider,
  type OAuthTokens,
  userForProfile,
} from '@authward/core'
import { ssoEmailDomain, syncSsoMembership, verifiedSsoDomain } from '@authward/plugins'
import { samlError } from './errors'
import { accountProviderId } from './rows'
import { linkSession } from './session-link'
import type { ResolvedSaml } from './settings'
import type { SamlState } from './state'
import type { SamlResult } from './ticket'
import type { SamlConnection } from './types'

const NO_TOKENS: OAuthTokens = {
  accessToken: '',
  refreshToken: undefined,
  idToken: undefined,
  accessTokenExpiresAt: undefined,
  refreshTokenExpiresAt: undefined,
  scopes: [],
  tokenType: undefined,
  raw: {},
}

/** The provider record accounts are linked under. It never starts an OAuth flow. */
function providerFor(row: SamlConnection, disableSignUp: boolean): OAuthProvider {
  return {
    id: accountProviderId(row.id),
    name: row.name,
    clientId: row.providerId,
    endpoints: { authorization: '', token: '' },
    defaultScopes: [],
    disableSignUp,
    getProfile: () => Promise.reject(new Error('SAML connections have no OAuth profile.')),
  }
}

/**
 * Where a sign-in that started at the identity provider lands. `RelayState` comes from there,
 * so it is followed only when the connection allows it, and never to a site that isn't trusted.
 */
function landingPage(ctx: EndpointContext, row: SamlConnection, relay: string | undefined): string {
  if (row.relayStateAsURL && relay)
    try {
      return checkCallbackURL(ctx, relay) ?? row.idpInitiatedURL ?? '/'
    } catch {
      ctx.context.logger.warn('saml: RelayState is not a trusted URL', {
        providerId: row.providerId,
      })
    }
  return row.idpInitiatedURL ?? '/'
}

/**
 * Signs the user in from a checked result. The email must be on a domain the connection's
 * organization verified, because an identity provider speaks only for its own domains. The
 * user is created at first sign-in (unless sign-up is off), joins the organization with the
 * role their groups map to, and goes through the usual sign-in gate (two-factor and risk).
 * @returns where to send the browser
 */
export async function finishSignIn(
  ctx: EndpointContext,
  settings: ResolvedSaml,
  row: SamlConnection,
  result: SamlResult,
  state: SamlState | null,
): Promise<string> {
  const { email } = result
  const owner = email ? await verifiedSsoDomain(ctx.context, ssoEmailDomain(email)) : null
  if (owner?.organizationId !== row.organizationId) throw samlError('SAML_EMAIL_NOT_ALLOWED')
  const provider = providerFor(row, settings.disableSignUp)
  const { user, isNew } = await userForProfile(ctx, {
    provider,
    profile: {
      id: result.subject,
      email,
      emailVerified: true,
      name: result.name,
      image: undefined,
      raw: { subject: result.subject, groups: [...(result.groups ?? [])] },
    },
    tokens: NO_TOKENS,
    trusted: true,
  })
  await syncSsoMembership(ctx.context, settings, row, user.id, result.groups)
  await emitEvent(ctx, {
    type: 'saml.sign-in',
    userId: user.id,
    detail: {
      organizationId: row.organizationId,
      providerId: row.providerId,
      isNew,
      idpInitiated: result.inResponseTo === undefined,
    },
  })
  const done = state ? (state.callbackURL ?? '/') : landingPage(ctx, row, result.relay)
  const signedIn = await completeSignIn(ctx, user, provider.id, { sso: true })
  const session = 'challenge' in signedIn ? null : signedIn.session
  if (row.idpSloUrl) await linkSession(ctx.context, result, user.id, session?.id ?? null)
  if ('challenge' in signedIn) return challengeUrl(done, signedIn)
  return isNew ? (state?.newUserCallbackURL ?? done) : done
}
