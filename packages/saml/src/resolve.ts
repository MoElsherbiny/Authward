import type { AuthContext } from '@authward/core'
import { ssoEmailDomain, verifiedSsoDomain } from '@authward/plugins'
import { samlError } from './errors'
import { connectionByProvider, connectionsOf, eq } from './rows'
import type { SignInSamlBody } from './schemas'
import type { SamlConnection } from './types'

async function organizationFor(
  context: AuthContext,
  body: SignInSamlBody,
): Promise<string | undefined> {
  if (body.email)
    return (await verifiedSsoDomain(context, ssoEmailDomain(body.email)))?.organizationId
  if (!body.organizationSlug) return undefined
  const organization = await context.store.findOne<{ id: string }>(
    'organization',
    eq({ slug: body.organizationSlug }),
  )
  return organization?.id
}

/**
 * The enabled connection a sign-in asks for: by `providerId`, or the one SAML connection
 * of the organization that verified the email's domain or has the slug. With both, they
 * must agree.
 * @throws AuthwardError SAML_NOT_FOUND or SAML_CHOOSE_CONNECTION
 */
export async function connectionFor(
  context: AuthContext,
  body: SignInSamlBody,
): Promise<SamlConnection> {
  const organizationId = await organizationFor(context, body)
  const wanted = body.email !== undefined || body.organizationSlug !== undefined
  if (wanted && !organizationId) throw samlError('SAML_NOT_FOUND')
  if (body.providerId) {
    const row = await connectionByProvider(context, body.providerId)
    if (!row?.enabled) throw samlError('SAML_NOT_FOUND')
    if (organizationId && row.organizationId !== organizationId) throw samlError('SAML_NOT_FOUND')
    return row
  }
  if (!organizationId) throw samlError('SAML_NOT_FOUND')
  const enabled = (await connectionsOf(context, organizationId)).filter((row) => row.enabled)
  const [only, ...others] = enabled
  if (!only) throw samlError('SAML_NOT_FOUND')
  if (others.length > 0) throw samlError('SAML_CHOOSE_CONNECTION')
  return only
}
