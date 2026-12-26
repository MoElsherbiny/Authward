import {
  authOrigin,
  checkCallbackURL,
  type EndpointContext,
  requireSession,
  type SessionData,
  type User,
} from '@authward/core'
import type { Billing } from './billing'
import { stripeError } from './errors'
import type { BillingAction, BillingReference } from './types'

/** Who is asking, and whose billing it is about. */
export interface BillingCaller {
  readonly user: SessionData['user']
  readonly reference: BillingReference
}

/**
 * The signed-in user and the billing they may touch: their own, or an organization's they
 * belong to and `authorizeOrganization` lets them read or manage.
 * @throws AuthwardError UNAUTHORIZED or STRIPE_NOT_ALLOWED
 */
export async function requireBilling(
  ctx: EndpointContext,
  { context, settings }: Billing,
  organizationId: string | undefined,
  action: BillingAction,
): Promise<BillingCaller> {
  const { user } = await requireSession(ctx)
  if (organizationId === undefined) return { user, reference: { type: 'user', id: user.id } }
  // One answer for a stranger and a member without the right, so ids can't be tried out.
  if (!context.schema.member) throw stripeError('STRIPE_NOT_ALLOWED')
  const member = await context.store.findOne<{ role: string }>('member', [
    { field: 'organizationId', value: organizationId },
    { field: 'userId', value: user.id },
  ])
  const allowed =
    member !== null &&
    (await settings.authorizeOrganization({
      user: user as unknown as User,
      organizationId,
      role: member.role,
      action,
      context,
    }))
  if (!allowed) throw stripeError('STRIPE_NOT_ALLOWED')
  return { user, reference: { type: 'organization', id: organizationId } }
}

/**
 * A full address on this app, which Stripe needs to send people back to.
 * @throws AuthwardError INVALID_CALLBACK_URL for another site
 */
export function returnAddress(ctx: EndpointContext, url: string): string {
  return new URL(checkCallbackURL(ctx, url) ?? '/', authOrigin(ctx)).toString()
}
