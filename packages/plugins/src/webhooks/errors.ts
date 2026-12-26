import { AuthwardError } from '@authward/core'

/** Errors of the `webhooks` plugin. */
export const WEBHOOK_ERROR_CODES: {
  readonly WEBHOOK_NOT_FOUND: 404
  readonly WEBHOOK_URL_NOT_ALLOWED: 400
  readonly WEBHOOK_LIMIT_REACHED: 400
  readonly WEBHOOK_INVALID_EVENTS: 400
  readonly WEBHOOK_DELIVERY_IN_PROGRESS: 409
} = {
  WEBHOOK_NOT_FOUND: 404,
  WEBHOOK_URL_NOT_ALLOWED: 400,
  WEBHOOK_LIMIT_REACHED: 400,
  WEBHOOK_INVALID_EVENTS: 400,
  WEBHOOK_DELIVERY_IN_PROGRESS: 409,
}

/** A webhook error code. */
export type WebhookErrorCode = keyof typeof WEBHOOK_ERROR_CODES

const MESSAGES: Record<WebhookErrorCode, string> = {
  WEBHOOK_NOT_FOUND: 'No such webhook endpoint or delivery.',
  WEBHOOK_URL_NOT_ALLOWED: 'Use a public https URL for the webhook endpoint.',
  WEBHOOK_LIMIT_REACHED: 'There are already as many webhook endpoints as allowed.',
  WEBHOOK_INVALID_EVENTS: 'List 1 to 50 event types, like user.created, user.* or *.',
  WEBHOOK_DELIVERY_IN_PROGRESS: 'This delivery is being sent right now. Try again in a minute.',
}

/** Makes a webhook error. */
export function webhookError(code: WebhookErrorCode): AuthwardError {
  return new AuthwardError(code, { status: WEBHOOK_ERROR_CODES[code], message: MESSAGES[code] })
}
