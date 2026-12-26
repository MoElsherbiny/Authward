import type { StandardSchemaV1 } from '@authward/core'
import { z } from 'zod'

const id = z.string().min(1).max(255)
const name = z.string().min(1).max(64)
const url = z.string().min(1).max(2048)

/** Whose billing a request is about. Leave `organizationId` out for the signed-in user's own. */
export interface BillingScope {
  readonly organizationId?: string | undefined
}

/** Body for `POST /stripe/checkout`. */
export interface CheckoutBody extends BillingScope {
  /** The plan's name. */
  readonly plan: string
  /** A key of the plan's `prices`. Default the first. */
  readonly interval?: string | undefined
  /** How many seats, for a plan with `seats: 'chosen'`. Default 1. */
  readonly seats?: number | undefined
  /** Where people land after paying: a path, or an address on a trusted origin. */
  readonly successURL: string
  /** Where the back button leads. */
  readonly cancelURL: string
}
const plan = {
  plan: name,
  interval: name.optional(),
  seats: z.int().min(1).max(100_000).optional(),
}
export const checkoutBody: StandardSchemaV1<CheckoutBody> = z.object({
  ...plan,
  organizationId: id.optional(),
  successURL: url,
  cancelURL: url,
})

/** Body for `POST /stripe/portal`. */
export interface PortalBody extends BillingScope {
  /** Where the portal's back link leads. */
  readonly returnURL: string
}
export const portalBody: StandardSchemaV1<PortalBody> = z.object({
  organizationId: id.optional(),
  returnURL: url,
})

/** Body for `POST /stripe/change-plan`. */
export interface ChangePlanBody extends BillingScope {
  readonly plan: string
  readonly interval?: string | undefined
  /** How many seats, for a plan with `seats: 'chosen'`. Default: as many as now. */
  readonly seats?: number | undefined
}
export const changePlanBody: StandardSchemaV1<ChangePlanBody> = z.object({
  ...plan,
  organizationId: id.optional(),
})

export const scopeInput: StandardSchemaV1<BillingScope> = z.object({
  organizationId: id.optional(),
})

/** Body for `auth.api.stripeEntitlements`: a user or an organization. */
export type EntitlementsBody =
  | { readonly userId: string; readonly organizationId?: undefined }
  | { readonly organizationId: string; readonly userId?: undefined }
export const entitlementsBody: StandardSchemaV1<EntitlementsBody> = z.union([
  z.strictObject({ userId: id }),
  z.strictObject({ organizationId: id }),
])

export const webhookBody: StandardSchemaV1<string> = z.string()
