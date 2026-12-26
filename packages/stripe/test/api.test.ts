import Stripe from 'stripe'
import { describe, expect, it } from 'vitest'
import { stripeClient } from '../src/client'
import { toForm } from '../src/form'
import { type StripeOptions, stripe, verifyStripeSignature } from '../src/index'
import { FakeStripe, WEBHOOK_SECRET } from './fake-stripe'
import { app, PLANS } from './fixture'

describe('requests to Stripe', () => {
  it('sends a request again with the same key after a fault, so nothing is made twice', async () => {
    // Arrange
    const { fake, person, URLS } = app()
    const ada = await person('ada')
    fake.failures.push('network', 503)

    // Act
    const { status } = await ada.call('/stripe/checkout', { plan: 'pro', ...URLS })

    // Assert
    const calls = fake.calls('POST', '/v1/customers')
    expect(status).toBe(200)
    expect(calls).toHaveLength(3)
    expect(new Set(calls.map(({ headers }) => headers.get('idempotency-key'))).size).toBe(1)
    expect(fake.customers.size).toBe(1)
  })

  it('answers 502 without Stripe’s message or the key, in the response and the log', async () => {
    // Arrange
    const lines: string[] = []
    const log = (_level: string, message: string, data: unknown) =>
      void lines.push(message + JSON.stringify(data))
    const { fake, person, URLS } = app({}, { logger: { log } })
    const ada = await person('ada')
    fake.failures.push(402)

    // Act
    const { status, data } = await ada.call('/stripe/checkout', { plan: 'pro', ...URLS })

    // Assert
    expect([status, data.code]).toEqual([502, 'STRIPE_REQUEST_FAILED'])
    expect(lines.join()).toContain('request refused')
    expect(lines.join() + JSON.stringify(data)).not.toMatch(/4242|sk_test/)
  })

  it('works through an official client the same way', async () => {
    // Arrange
    const fake = new FakeStripe()
    const client = new Stripe('sk_test_official', {
      httpClient: Stripe.createFetchHttpClient(fake.fetch),
      maxNetworkRetries: 0,
    })
    const { person, URLS } = app({ client })
    const ada = await person('ada')

    // Act
    const { data } = await ada.call('/stripe/checkout', { plan: 'pro', ...URLS })
    fake.failures.push(400)
    const refused = await ada.call('/stripe/checkout', { plan: 'pro', ...URLS })

    // Assert
    expect(data.url).toContain('checkout.stripe.com')
    const [checkout] = fake.calls('POST', '/v1/checkout/sessions')
    expect(checkout?.form.get('line_items[0][price]')).toBe('price_pro')
    expect(checkout?.form.get('subscription_data[trial_period_days]')).toBe('14')
    expect(checkout?.headers.get('authorization')).toBe('Bearer sk_test_official')
    expect(checkout?.headers.get('idempotency-key')).toBeTruthy()
    expect(refused.data.code).toBe('STRIPE_REQUEST_FAILED')
  })

  it('agrees with the official library about signatures', async () => {
    // Arrange
    const payload = '{"id":"evt_1","note":"é"}'
    const header = await new Stripe('sk_test_x').webhooks.generateTestHeaderStringAsync({
      payload,
      secret: WEBHOOK_SECRET,
    })

    // Act
    const valid = await verifyStripeSignature({
      payload,
      header,
      secrets: [WEBHOOK_SECRET],
      now: new Date(),
    })

    // Assert
    expect(valid).toBe(true)
  })

  it('encodes nested parameters', () => {
    // Act
    const form = toForm({ a: { b: [{ c: 1 }, true] }, gone: undefined, empty: null })

    // Assert
    expect(decodeURIComponent(form)).toBe('a[b][0][c]=1&a[b][1]=true&empty=')
  })
})

describe('customers', () => {
  it('are created at sign-up when asked, and follow the user’s address', async () => {
    // Arrange
    const { auth, fake, person, settle } = app({ createCustomerOnSignUp: true })
    const ada = await person('ada')
    await settle()
    const { store, events } = await auth.$context
    await store.updateMany('user', [{ field: 'id', value: ada.id }], { email: 'new@example.com' })

    // Act
    await events.emit({
      type: 'email.changed',
      userId: ada.id,
      ipAddress: null,
      userAgent: null,
      at: new Date(),
    })
    await settle()

    // Assert
    expect([...fake.customers.values()]).toMatchObject([{ email: 'new@example.com' }])
  })
})

describe('options', () => {
  const good = { apiKey: 'sk_test_1', webhookSecret: 'whsec_1', plans: PLANS }
  const [pro] = PLANS

  it.each<[string, Partial<StripeOptions>]>([
    ['apiKey or client', { apiKey: '' }],
    ['secret (sk_)', { apiKey: 'pk_test_1' }],
    ['webhookSecret', { webhookSecret: '' }],
    ['at least one plan', { plans: [] }],
    ['same name', { plans: [pro, { name: 'pro', prices: { month: 'price_other' } }] }],
    ['share a price', { plans: [pro, { name: 'plus', prices: { month: 'price_pro' } }] }],
    ['price ids', { plans: [{ name: 'x', prices: { month: 'prod_1' } }] }],
    ['trialDays', { plans: [{ ...pro, trialDays: 0 }] }],
    ['plan name', { plans: [{ ...pro, name: 'a b' }] }],
  ])('names what is wrong: %s', (message, options) => {
    // Act and assert
    expect(() => stripe({ ...good, ...options })).toThrow(message)
  })

  it('tells the client which routes are reads', () => {
    // Act and assert
    expect(stripeClient().pathMethods).toMatchObject({ '/stripe/entitlements': 'GET' })
  })
})
