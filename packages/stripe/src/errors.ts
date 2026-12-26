import { AuthwardError } from '@authward/core'

/** Error codes the `stripe` plugin adds, with their HTTP status. */
export const STRIPE_ERROR_CODES: {
  readonly STRIPE_REQUEST_FAILED: 502
  readonly STRIPE_INVALID_SIGNATURE: 400
  readonly STRIPE_EVENT_IN_PROGRESS: 409
  readonly STRIPE_UNKNOWN_PLAN: 400
  readonly STRIPE_SUBSCRIPTION_EXISTS: 409
  readonly STRIPE_NO_SUBSCRIPTION: 404
  readonly STRIPE_NO_CUSTOMER: 404
  readonly STRIPE_NOT_ALLOWED: 403
} = {
  STRIPE_REQUEST_FAILED: 502,
  STRIPE_INVALID_SIGNATURE: 400,
  STRIPE_EVENT_IN_PROGRESS: 409,
  STRIPE_UNKNOWN_PLAN: 400,
  STRIPE_SUBSCRIPTION_EXISTS: 409,
  STRIPE_NO_SUBSCRIPTION: 404,
  STRIPE_NO_CUSTOMER: 404,
  STRIPE_NOT_ALLOWED: 403,
}

/** One of {@link STRIPE_ERROR_CODES}. */
export type StripeErrorCode = keyof typeof STRIPE_ERROR_CODES

const MESSAGES: Readonly<Record<StripeErrorCode, string>> = {
  STRIPE_REQUEST_FAILED: 'The payment provider did not answer as expected. Try again.',
  STRIPE_INVALID_SIGNATURE: 'The webhook signature is not valid.',
  STRIPE_EVENT_IN_PROGRESS: 'This event is being handled right now.',
  STRIPE_UNKNOWN_PLAN: 'There is no such plan or billing interval.',
  STRIPE_SUBSCRIPTION_EXISTS: 'There is a subscription already. Change its plan instead.',
  STRIPE_NO_SUBSCRIPTION: 'There is no active subscription.',
  STRIPE_NO_CUSTOMER: 'There is nothing to manage yet. Start a subscription first.',
  STRIPE_NOT_ALLOWED: 'You may not manage billing here.',
}

/** Makes an error of this plugin. */
export function stripeError(code: StripeErrorCode, cause?: unknown): AuthwardError {
  return new AuthwardError(code, {
    status: STRIPE_ERROR_CODES[code],
    message: MESSAGES[code],
    ...(cause === undefined ? {} : { cause }),
  })
}
