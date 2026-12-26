import type { AuthContext } from '@authward/core'
import { createStripeApi, type StripeApi } from './api'
import type { ResolvedStripe } from './types'

/** What every part of the plugin works with. One per auth instance. */
export interface Billing {
  readonly context: AuthContext
  readonly settings: ResolvedStripe
  readonly api: StripeApi
}

/** Makes one {@link Billing} per auth instance and hands the same one out again. */
export function billingFor(settings: ResolvedStripe): (context: AuthContext) => Billing {
  // By store: a call can get a copy of the context, and all of them share the store.
  const known = new WeakMap<AuthContext['store'], Billing>()
  return (context) => {
    let billing = known.get(context.store)
    if (!billing) {
      billing = { context, settings, api: createStripeApi(context, settings) }
      known.set(context.store, billing)
    }
    return billing
  }
}
