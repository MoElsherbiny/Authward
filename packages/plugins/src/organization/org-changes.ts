import { AuthwardError, type EndpointContext } from '@authward/core'
import { checkRanges } from './ip-range'
import { requireProof, weakens } from './proof'
import { organizationGuard } from './registry'
import type { UpdateOrganizationBody } from './schemas'
import { checkSecurity, type MemberAccess, type ResolvedOrganization } from './service'
import type { Organization, OrganizationSettings } from './types'

/**
 * Checks that new settings can work: valid IP ranges, and SSO only when it is set up.
 * @throws AuthwardError BAD_REQUEST
 */
export async function checkNewSettings(
  ctx: EndpointContext,
  organization: Organization,
  next: OrganizationSettings,
): Promise<void> {
  checkRanges(next.ipAllowList)
  if (next.requireSso !== true || organization.settings?.requireSso === true) return
  const guard = organizationGuard(ctx.context)
  if (!guard)
    throw new AuthwardError('BAD_REQUEST', { message: 'requireSso needs the sso plugin.' })
  await guard.change(ctx.context, organization.id, next)
}

/** The fields to write, after checking new security settings won't lock the caller out. */
export async function organizationChanges(
  ctx: EndpointContext,
  settings: ResolvedOrganization,
  access: MemberAccess,
  data: UpdateOrganizationBody['data'],
): Promise<Record<string, unknown>> {
  const { settings: asked, ...fields } = data
  const update = Object.fromEntries(
    Object.entries(fields).filter(([, value]) => value !== undefined),
  )
  if (!asked) return update
  const next = { ...access.organization.settings, ...asked }
  await checkNewSettings(ctx, access.organization, next)
  if (weakens(access.organization.settings, next)) await requireProof(ctx, settings, access)
  try {
    checkSecurity(ctx, { ...access.organization, settings: next }, access)
  } catch {
    throw new AuthwardError('BAD_REQUEST', {
      message: 'These settings would lock you out of the organization.',
    })
  }
  return { ...update, settings: next }
}
