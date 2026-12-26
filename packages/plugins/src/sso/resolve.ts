import type { AuthContext } from '@authward/core'
import { ssoError } from './errors'
import { connectionByProvider, connectionsOf, eq, verifiedOwner } from './rows'
import type { SignInSsoBody } from './schemas'
import type { SsoConnectionRow } from './types'

/** The part of an email after `@`, in lower case. */
export const emailDomain = (email: string): string =>
  email.slice(email.lastIndexOf('@') + 1).toLowerCase()

async function organizationFor(
  context: AuthContext,
  body: SignInSsoBody,
): Promise<string | undefined> {
  if (body.email) return (await verifiedOwner(context, emailDomain(body.email)))?.organizationId
  if (!body.organizationSlug) return undefined
  const organization = await context.store.findOne<{ id: string }>(
    'organization',
    eq({ slug: body.organizationSlug }),
  )
  return organization?.id
}

/**
 * The enabled connection a sign-in asks for: by `providerId`, or the one connection of the
 * organization that verified the email's domain or has the slug. With both, they must agree.
 * @throws AuthwardError SSO_NOT_FOUND or SSO_CHOOSE_CONNECTION
 */
export async function connectionFor(
  context: AuthContext,
  body: SignInSsoBody,
): Promise<SsoConnectionRow> {
  const organizationId = await organizationFor(context, body)
  const wanted = body.email !== undefined || body.organizationSlug !== undefined
  if (wanted && !organizationId) throw ssoError('SSO_NOT_FOUND')
  if (body.providerId) {
    const row = await connectionByProvider(context, body.providerId)
    if (!row?.enabled) throw ssoError('SSO_NOT_FOUND')
    if (organizationId && row.organizationId !== organizationId) throw ssoError('SSO_NOT_FOUND')
    return row
  }
  if (!organizationId) throw ssoError('SSO_NOT_FOUND')
  const enabled = (await connectionsOf(context, organizationId)).filter((row) => row.enabled)
  const [only, ...others] = enabled
  if (!only) throw ssoError('SSO_NOT_FOUND')
  if (others.length > 0) throw ssoError('SSO_CHOOSE_CONNECTION')
  return only
}
