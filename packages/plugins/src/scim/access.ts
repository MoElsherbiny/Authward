import type { AuthContext, SignInGate, User } from '@authward/core'
import { organizationSettings } from '../organization/registry'
import { removeMembership } from '../organization/rows'
import { findMember, isOwner } from '../organization/service'
import { emailDomain } from '../sso/resolve'
import { verifiedOwner } from '../sso/rows'
import { linksOfUser } from './links'
import type { ScimUserRow } from './types'

/** Whether an email is on a domain the organization verified, which its directory speaks for. */
export async function ownsEmail(
  context: AuthContext,
  organizationId: string,
  email: string,
): Promise<boolean> {
  return (await verifiedOwner(context, emailDomain(email)))?.organizationId === organizationId
}

/** The links that turn the user off, and whether the directory still speaks for their email. */
async function inactiveLinks(
  context: AuthContext,
  user: Pick<User, 'id' | 'email'>,
): Promise<{ link: ScimUserRow; owns: boolean }[]> {
  if (!context.schema.scimUser) return []
  const off = (await linksOfUser(context, user.id)).filter((link) => !link.active)
  if (off.length === 0) return []
  const owner = await verifiedOwner(context, emailDomain(user.email))
  return off.map((link) => ({ link, owns: owner?.organizationId === link.organizationId }))
}

/**
 * Whether a directory turned this user off. It counts only while their email is on a domain
 * that organization verified, so a company can't lock people out of an account it no longer
 * speaks for.
 */
export async function isDeprovisioned(
  context: AuthContext,
  user: Pick<User, 'id' | 'email'>,
): Promise<boolean> {
  return (await inactiveLinks(context, user)).some(({ owns }) => owns)
}

/** Takes a user out of the directory's organization. An owner's membership always stays. */
export async function leaveOrganization(
  context: AuthContext,
  organizationId: string,
  userId: string,
): Promise<void> {
  const settings = organizationSettings(context)
  const member = await findMember(context, organizationId, userId)
  if (member && !isOwner(settings, member.role))
    await removeMembership(context, settings, organizationId, userId)
}

/**
 * Stops users the directory deactivated or deleted, at every sign-in method. Their
 * sessions ended when it happened.
 */
export const scimGate: SignInGate = {
  async assess({ user }, { context }) {
    const links = await inactiveLinks(context, user)
    if (links.some(({ owns }) => owns)) return { action: 'block', reason: 'deprovisioned' }
    // The person may come back to the app, but not to the organization that turned them off.
    for (const { link } of links) await leaveOrganization(context, link.organizationId, user.id)
    return undefined
  },
  async mayHoldSession(user, { context }) {
    return !(await isDeprovisioned(context, user))
  },
}
