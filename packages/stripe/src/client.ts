/**
 * The client plugin for `createAuthClient`, and helpers that read entitlements in the browser.
 * They decide what to show. What people may do is decided on the server.
 * @module
 */

export { hasFeature, withinLimit } from './features'

/** The shape `@authward/client` accepts as a plugin. */
export interface StripeClientPlugin {
  readonly id: string
  readonly pathMethods: Readonly<Record<string, 'GET' | 'POST'>>
}

/**
 * For `stripe`: tells the client which routes are reads. Typed methods come from the server.
 * @example
 * const client = createAuthClient<typeof auth>({ plugins: [stripeClient()] })
 * const { data } = await client.stripe.checkout({ plan: 'pro', successURL: '/', cancelURL: '/' })
 * if (data) location.assign(data.url)
 */
export function stripeClient(): StripeClientPlugin {
  return {
    id: 'stripe',
    pathMethods: {
      '/stripe/subscriptions': 'GET',
      '/stripe/entitlements': 'GET',
      '/stripe/cancel': 'POST',
      '/stripe/resume': 'POST',
    },
  }
}
