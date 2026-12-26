import { AuthwardError } from '@authward/core'
import type { ResolvedStripe, StripeOptions, StripePlan } from './types'

/** The Stripe API version this package was written against. */
export const STRIPE_API_VERSION = '2026-12-16.endive'

function invalid(message: string): AuthwardError {
  return new AuthwardError('INVALID_OPTIONS', { message: `stripe: ${message}` })
}

function checkPlan(plan: StripePlan): void {
  const name = plan.name.slice(0, 64)
  if (!/^[a-z0-9][a-z0-9._-]{0,63}$/i.test(plan.name))
    throw invalid(`the plan name "${name}" must be letters, digits, dots and dashes.`)
  const prices = Object.values(plan.prices)
  if (prices.length === 0 || prices.some((price) => !/^price_\w+$/.test(price)))
    throw invalid(`the plan "${name}" needs Stripe price ids, like price_123.`)
  const days = plan.trialDays
  if (days !== undefined && !(Number.isInteger(days) && days >= 1 && days <= 730))
    throw invalid(`the plan "${name}" has trialDays outside 1 to 730.`)
}

function checkPlans(plans: readonly StripePlan[]): void {
  if (plans.length === 0) throw invalid('list at least one plan.')
  for (const plan of plans) checkPlan(plan)
  const names = plans.map((plan) => plan.name)
  const prices = plans.flatMap((plan) => Object.values(plan.prices))
  if (new Set(names).size < names.length) throw invalid('two plans have the same name.')
  if (new Set(prices).size < prices.length) throw invalid('two plans share a price id.')
}

function checkSecrets(secrets: string | readonly string[]): readonly string[] {
  const list = [secrets].flat()
  if (list.length === 0 || list.some((secret) => typeof secret !== 'string' || !secret))
    throw invalid('webhookSecret is missing. Copy it from the webhook endpoint in Stripe.')
  return list
}

/** Requests go out with a key or through a client: one of them, and only one. */
function checkAccess({ apiKey, client }: StripeOptions): void {
  if (!apiKey === !client) throw invalid('give apiKey or client, and not both.')
  if (apiKey && !/^(sk|rk)_/.test(apiKey))
    throw invalid('apiKey must be a secret (sk_) or restricted (rk_) key.')
  if (client && typeof client.rawRequest !== 'function')
    throw invalid('client must be a stripe client, version 17 or later.')
}

const MANAGERS: ReadonlySet<string> = new Set(['owner', 'admin'])

const DEFAULTS: Omit<ResolvedStripe, 'webhookSecrets' | 'plans'> = {
  apiKey: null,
  client: null,
  createCustomerOnSignUp: false,
  authorizeOrganization: ({ role, action }) =>
    action === 'read' || role.split(',').some((part) => MANAGERS.has(part.trim())),
  allowPastDue: true,
  trialWithoutCard: false,
  allowPromotionCodes: false,
  automaticTax: false,
  prorationBehavior: 'create_prorations',
  onDelete: 'cancel',
  onEvent: null,
  apiVersion: STRIPE_API_VERSION,
  fetch: null,
}

/**
 * Checks the options and fills in defaults.
 * @throws AuthwardError INVALID_OPTIONS naming the option, never its value
 */
export function resolveStripe({ webhookSecret, ...options }: StripeOptions): ResolvedStripe {
  checkAccess({ webhookSecret, ...options })
  checkPlans(options.plans)
  const given = Object.entries(options).filter(([, value]) => value !== undefined)
  return {
    ...DEFAULTS,
    ...Object.fromEntries(given),
    plans: options.plans,
    webhookSecrets: checkSecrets(webhookSecret),
  }
}
