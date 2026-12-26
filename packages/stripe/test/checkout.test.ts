import { describe, expect, it } from 'vitest'
import { app } from './fixture'

describe('checkout', () => {
  it('creates one customer and opens Checkout for the plan, with a trial', async () => {
    // Arrange
    const { fake, person, URLS } = app()
    const ada = await person('ada')

    // Act
    const first = await ada.call('/stripe/checkout', { plan: 'pro', ...URLS })
    await ada.call('/stripe/checkout', { plan: 'pro', interval: 'year', ...URLS })

    // Assert
    expect(first.data.url).toMatch(/^https:\/\/checkout\.stripe\.com\//)
    const [customer, ...others] = fake.calls('POST', '/v1/customers')
    expect(others).toEqual([])
    expect(Object.fromEntries(customer?.form ?? [])).toEqual({
      name: 'ada',
      email: 'ada@example.com',
      'metadata[authward_type]': 'user',
      'metadata[authward_id]': ada.id,
    })
    expect(customer?.headers.get('authorization')).toBe('Bearer sk_test_1')
    expect(customer?.headers.get('stripe-version')).toBe('2026-12-16.endive')
    const [month, year] = fake.calls('POST', '/v1/checkout/sessions')
    expect(Object.fromEntries(month?.form ?? [])).toMatchObject({
      mode: 'subscription',
      customer: expect.stringMatching(/^cus_/),
      'line_items[0][price]': 'price_pro',
      'line_items[0][quantity]': '1',
      success_url: 'http://app.test/done',
      cancel_url: 'http://app.test/pricing',
      'subscription_data[trial_period_days]': '14',
    })
    expect(year?.form.get('line_items[0][price]')).toBe('price_pro_year')
  })

  it('ends up with one customer when two requests race', async () => {
    // Arrange
    const { auth, fake, person, URLS } = app()
    const ada = await person('ada')

    // Act
    const answers = await Promise.all(
      [1, 2, 3].map(() => ada.call('/stripe/checkout', { plan: 'pro', ...URLS })),
    )

    // Assert
    expect(answers.map(({ status }) => status)).toEqual([200, 200, 200])
    expect(await (await auth.$context).store.count('stripeCustomer')).toBe(1)
    expect(fake.customers.size).toBe(1)
  })

  it('gives one trial, and refuses a second subscription while one is running', async () => {
    // Arrange
    const { fake, person, buy, webhook, URLS } = app()
    const ada = await person('ada')
    const subscription = await buy(ada, { plan: 'pro' })

    // Act
    const second = await ada.call('/stripe/checkout', { plan: 'pack', ...URLS })
    Object.assign(subscription, { status: 'canceled' })
    await webhook('customer.subscription.deleted', subscription)
    const again = await ada.call('/stripe/checkout', { plan: 'pro', ...URLS })

    // Assert
    expect([second.status, second.data.code]).toEqual([409, 'STRIPE_SUBSCRIPTION_EXISTS'])
    expect(again.status).toBe(200)
    const last = fake.calls('POST', '/v1/checkout/sessions').at(-1)
    expect(last?.form.has('subscription_data[trial_period_days]')).toBe(false)
  })

  it('refuses unknown plans, other sites, strangers and visitors', async () => {
    // Arrange
    const { fake, call, person, team, URLS } = app()
    const ada = await person('ada')
    const eve = await person('eve')
    const organizationId = await team(ada)
    const body = { plan: 'pro', ...URLS }

    // Act
    const answers = [
      await ada.call('/stripe/checkout', { ...body, plan: 'gold' }),
      await ada.call('/stripe/checkout', { ...body, interval: 'constructor' }),
      await ada.call('/stripe/checkout', { ...body, successURL: 'https://evil.example' }),
      await eve.call('/stripe/checkout', { ...body, organizationId }),
      await eve.call(`/stripe/entitlements?organizationId=${organizationId}`),
      await call('/stripe/checkout', body),
    ]

    // Assert
    expect(answers.map(({ data }) => data.code)).toEqual([
      'STRIPE_UNKNOWN_PLAN',
      'STRIPE_UNKNOWN_PLAN',
      'INVALID_CALLBACK_URL',
      'STRIPE_NOT_ALLOWED',
      'STRIPE_NOT_ALLOWED',
      'UNAUTHORIZED',
    ])
    expect(fake.requests).toEqual([])
  })

  it('opens the portal for a customer, and has nothing to show before', async () => {
    // Arrange
    const { person, buy, fake } = app()
    const ada = await person('ada')
    const before = await ada.call('/stripe/portal', { returnURL: '/settings' })
    await buy(ada, { plan: 'pro' })

    // Act
    const { data } = await ada.call('/stripe/portal', { returnURL: '/settings' })

    // Assert
    expect(before.data.code).toBe('STRIPE_NO_CUSTOMER')
    expect(data.url).toBe('https://billing.stripe.com/p/1')
    const [call] = fake.calls('POST', '/v1/billing_portal/sessions')
    expect(call?.form.get('return_url')).toBe('http://app.test/settings')
  })
})

describe('changing a subscription', () => {
  it('moves to another plan, cancels at the period end and takes that back', async () => {
    // Arrange
    const { person, buy, fake } = app()
    const ada = await person('ada')
    const { items } = await buy(ada, { plan: 'pack', seats: 3 })

    // Act
    const changed = await ada.call('/stripe/change-plan', { plan: 'pro' })
    const canceled = await ada.call('/stripe/cancel', {})
    const resumed = await ada.call('/stripe/resume', {})

    // Assert
    const [update] = fake.calls('POST', /^\/v1\/subscriptions\//)
    expect(Object.fromEntries(update?.form ?? [])).toEqual({
      'items[0][id]': items.data[0]?.id,
      'items[0][price]': 'price_pro',
      'items[0][quantity]': '1',
      proration_behavior: 'create_prorations',
    })
    expect(changed.data).toMatchObject({ plan: 'pro', interval: 'month', seats: 1 })
    expect(canceled.data.cancelAtPeriodEnd).toBe(true)
    expect(resumed.data.cancelAtPeriodEnd).toBe(false)
    expect(changed.data).not.toHaveProperty('syncVersion')
  })

  it('refuses plan changes while past_due and ends trial immediately on trial upgrades', async () => {
    // Arrange
    const { person, buy, webhook, fake } = app()
    const ada = await person('ada')
    const subscription = await buy(ada, { plan: 'pro' })

    // Act: upgrading from a trialing plan to a plan without a trial (or higher rank) ends the trial now
    const upgraded = await ada.call('/stripe/change-plan', { plan: 'team' })
    Object.assign(subscription, { status: 'past_due' })
    await webhook('customer.subscription.updated', subscription)
    const callsBeforePastDue = fake.calls('POST', /^\/v1\/subscriptions\//).length
    const whilePastDue = await ada.call('/stripe/change-plan', { plan: 'pack', seats: 10 })

    // Assert
    expect(upgraded.status).toBe(200)
    const [upgradeCall] = fake.calls('POST', /^\/v1\/subscriptions\//)
    expect(upgradeCall?.form.get('trial_end')).toBe('now')
    expect(upgradeCall?.form.get('payment_behavior')).toBe('error_if_incomplete')
    expect([whilePastDue.status, whilePastDue.data.code]).toEqual([403, 'STRIPE_NOT_ALLOWED'])
    expect(fake.calls('POST', /^\/v1\/subscriptions\//)).toHaveLength(callsBeforePastDue)
  })
})
