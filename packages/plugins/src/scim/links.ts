import { type AuthContext, type EndpointContext, emitEvent, type User } from '@authward/core'
import { clearPendingChallenges } from '../shared/challenges'
import { eq } from '../shared/endpoint-types'
import { verifiedOwner } from '../sso/rows'
import type { ScimUserInput } from './input'
import { scimProblem } from './protocol'
import type { ScimUserRow } from './types'

/** The table of users the directory manages. */
export const LINK_MODEL = 'scimUser'

type Row = Record<string, unknown>

/** The organization's link for a user, when the directory has not deleted it. */
export function linkOf(
  context: AuthContext,
  organizationId: string,
  userId: string,
): Promise<ScimUserRow | null> {
  return context.store.findOne<ScimUserRow & Row>(
    LINK_MODEL,
    eq({ organizationId, userId, removed: false }),
  )
}

/** The organization's link with this userName, deleted or not. */
export function linkByUserName(
  context: AuthContext,
  organizationId: string,
  userName: string,
): Promise<ScimUserRow | null> {
  return context.store.findOne<ScimUserRow & Row>(LINK_MODEL, eq({ organizationId, userName }))
}

/** Every link of a user, across organizations. */
export function linksOfUser(context: AuthContext, userId: string): Promise<ScimUserRow[]> {
  return context.store.findMany<ScimUserRow & Row>(LINK_MODEL, { where: eq({ userId }), limit: 50 })
}

/** A user by id. */
export function userById(context: AuthContext, id: string): Promise<User | null> {
  return context.store.findOne<User & Row>('user', eq({ id }))
}

/**
 * The directory speaks only for the domains its organization proved it owns, so it can
 * never create or take over an account on someone else's domain.
 * @throws AuthwardError SCIM_INVALID_VALUE
 */
export async function checkDomain(
  context: AuthContext,
  organizationId: string,
  email: string,
): Promise<void> {
  const domain = email.slice(email.lastIndexOf('@') + 1)
  const owner = await verifiedOwner(context, domain)
  if (owner?.organizationId !== organizationId)
    throw scimProblem(
      'SCIM_INVALID_VALUE',
      "The email's domain is not verified by this organization.",
    )
}

/** The columns a link keeps from the directory. */
export function linkColumns(input: ScimUserInput): Row {
  return {
    userName: input.userName.toLowerCase(),
    externalId: input.externalId,
    displayName: input.displayName,
  }
}

/** Ends every session of a user who loses access, and records why. */
export async function cutAccess(
  ctx: EndpointContext,
  link: ScimUserRow,
  type: 'scim.user-deactivated' | 'scim.user-removed',
): Promise<void> {
  const count = await ctx.context.sessions.revokeForUser(link.userId)
  await clearPendingChallenges(ctx.context, link.userId)
  await emitEvent(ctx, {
    type,
    userId: link.userId,
    detail: { organizationId: link.organizationId, sessionsEnded: count },
  })
}
