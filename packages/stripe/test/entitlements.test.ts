import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { hasFeature, withinLimit } from '../src/index'
import { app } from './fixture'

const DAY = 86_400_000

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-20T10:00:00Z'))
})
afterEach(() => vi.useRealTimers())

describe('entitlements', () => {
  it('follow the plan while the subscription gives access', async () => {
    // Arrange
    const { auth, person, buy, webhook } = app()
    const ada = await person('ada')
    const read = () => auth.api.stripeEntitlements({ body: { userId: ada.id } })
    const none = await read()
    const subscription = await buy(ada, { plan: 'pro' })
    const statuses = ['active', 'past_due', 'unpaid', 'paused', 'incomplete', 'canceled']

    // Act
    const trial = await read()
    const active: boolean[] = []
    for (const status of statuses) {
      Object.assign(subscription, { status })
      await webhook('customer.subscription.updated', subscription)
      active.push((await read()).active)
    }

    // Assert
    expect(none).toMatchObject({ active: false, plan: null, features: [] })
    expect(trial).toMatchObject({ active: true, plan: 'pro', trialing: true, seats: 1 })
    expect([hasFeature(trial, 'export'), hasFeature(trial, 'sso')]).toEqual([true, false])
    expect([withinLimit(trial, 'projects', 9), withinLimit(trial, 'projects', 10)]).toEqual([
      true,
      false,
    ])
    expect(withinLimit({ active: true, limits: { projects: null } }, 'projects', 1e9)).toBe(true)
    expect(withinLimit(trial, 'constructor', 0)).toBe(false)
    expect(active).toEqual([true, true, false, false, false, false])
  })

  it('asks Stripe when webhooks went missing, and stops trusting old news after three days', async () => {
    // Arrange
    const { auth, person, buy, fake } = app()
    const ada = await person('ada')
    const subscription = await buy(ada, { plan: 'pro' })
    const read = () => auth.api.stripeEntitlements({ body: { userId: ada.id } })
    const [item] = subscription.items.data
    vi.setSystemTime(Date.now() + 31 * DAY)
    Object.assign(item ?? {}, { current_period_end: Date.now() / 1000 + 86_400 })

    // Act
    const renewed = await read()
    vi.setSystemTime(Date.now() + 2 * DAY)
    fake.failures.push(...Array(12).fill(500))
    const unsure = await read()
    vi.setSystemTime(Date.now() + 3 * DAY)
    const stale = await read()

    // Assert
    expect(renewed.active).toBe(true)
    expect(unsure.active).toBe(true)
    expect(stale.active).toBe(false)
  })

  it('does not grant active entitlements for an unconfigured Stripe price', async () => {
    // Arrange
    const { auth, person, buy, webhook } = app()
    const ada = await person('ada')
    const subscription = await buy(ada, { plan: 'pro' })
    const [item] = subscription.items.data
    Object.assign(item ?? {}, { price: { id: 'price_other_product' } })
    Object.assign(subscription, { status: 'active' })
    await webhook('customer.subscription.updated', subscription)

    // Act
    const entitlements = await auth.api.stripeEntitlements({ body: { userId: ada.id } })

    // Assert
    expect(entitlements).toMatchObject({ active: false, plan: null, features: [] })
  })
})
