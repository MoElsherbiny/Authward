import { type AuthContext, type AuthEvent, emitEvent, type User } from '@authward/core'
import { joinOrganization, reportSkippedJoin } from './membership'
import { eq, findMember, type ResolvedOrganization } from './service'
import type { Organization } from './types'

type Row = Record<string, unknown>

/**
 * Adds a user with a verified email to every organization that auto-joins their domain.
 * Organizations at their member limit are skipped, and so are ones the user was removed from.
 */
export async function autoJoin(
  context: AuthContext,
  settings: ResolvedOrganization,
  user: User,
): Promise<void> {
  if (!user.emailVerified) return
  const domain = user.email.slice(user.email.lastIndexOf('@') + 1).toLowerCase()
  if (!domain) return
  const organizations = await context.store.findMany<Organization & Row>('organization', {
    where: eq({ autoJoinDomain: domain }),
    limit: 50,
  })
  for (const organization of organizations) {
    // Compared again in code: some databases treat `exámple.com` as `example.com`.
    if (organization.autoJoinDomain !== domain) continue
    const organizationId = organization.id
    const userId = user.id
    if (await findMember(context, organizationId, userId)) continue
    const { outcome } = await joinOrganization(context, {
      organizationId,
      userId,
      role: settings.autoJoinRole,
      limit: settings.membershipLimit,
      automatic: true,
    })
    await reportSkippedJoin(context, { organizationId, userId, via: 'auto-join' }, outcome)
    if (outcome !== 'added') continue
    await emitEvent(
      { context },
      {
        type: 'organization.member-added',
        userId: user.id,
        detail: { organizationId, role: settings.autoJoinRole, via: 'auto-join' },
      },
    )
  }
}

/** Follows sessions: a closed one forgets its open organization, a renewed one keeps it. */
export async function followSession(
  context: AuthContext,
  event: Pick<AuthEvent, 'type' | 'sessionId' | 'detail'>,
): Promise<void> {
  const { type, sessionId, detail } = event
  if (!sessionId) return
  if (type === 'sign-out' || type === 'session.revoked')
    await context.store.deleteMany('activeOrganization', eq({ sessionId }))
  if (type === 'session.rotated')
    await context.store.updateMany(
      'activeOrganization',
      eq({ sessionId: detail?.sourceSessionId }),
      { sessionId },
    )
}
