import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { app } from './fixture'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-20T10:00:00Z'))
})
afterEach(() => vi.useRealTimers())

const stripeEvents = (events: { type: string }[]) =>
  events.map(({ type }) => type).filter((type) => type.startsWith('stripe.'))

describe('webhook events', () => {
  it('stores what Stripe says now, whatever order events arrive in', async () => {
    // Arrange
    const { person, buy, webhook, events } = app()
    const ada = await person('ada')
    const subscription = await buy(ada, { plan: 'pro' })
    const old = structuredClone(subscription)
    Object.assign(subscription, { status: 'canceled', ended_at: 1 })

    // Act
    await webhook('customer.subscription.deleted', subscription)
    const late = await webhook('customer.subscription.updated', old)
    const { data } = await ada.call('/stripe/subscriptions')

    // Assert
    expect(late.status).toBe(200)
    expect(data).toMatchObject([{ status: 'canceled', plan: 'pro' }])
    expect(stripeEvents(events)).toEqual([
      'stripe.customer-created',
      'stripe.subscription-started',
      'stripe.subscription-ended',
    ])
  })

  it('keeps the newest state when an older read answers last', async () => {
    // Arrange
    const { person, buy, webhook, fake } = app()
    const ada = await person('ada')
    const subscription = await buy(ada, { plan: 'pro' })
    let release = () => {}
    let held = false
    fake.beforeAnswer = ({ method }) => {
      if (held || method !== 'GET') return undefined
      held = true
      return new Promise<void>((resolve) => {
        release = resolve
      })
    }

    // Act: the first event reads "trialing" and is held back while the second one finishes.
    const slow = webhook('customer.subscription.updated', subscription)
    await vi.waitFor(() => expect(held).toBe(true))
    Object.assign(subscription, { status: 'past_due' })
    await webhook('customer.subscription.updated', subscription)
    release()
    await slow

    // Assert
    const { data } = await ada.call('/stripe/subscriptions')
    expect(data[0].status).toBe('past_due')
  })

  it('handles an event once, and again when it failed', async () => {
    // Arrange
    const seen: string[] = []
    let broken = true
    const { person, webhook, buy, fake } = app({
      onEvent: ({ id }) => {
        seen.push(id)
        if (id === 'evt_x' && broken) throw new Error('database is down')
      },
    })
    const ada = await person('ada')
    const subscription = await buy(ada, { plan: 'pro' })
    const reads = () => fake.calls('GET', /subscriptions/).length

    // Act
    const failed = await webhook('customer.subscription.updated', subscription, 'evt_x')
    broken = false
    const worked = await webhook('customer.subscription.updated', subscription, 'evt_x')
    const before = reads()
    const repeated = await webhook('customer.subscription.updated', subscription, 'evt_x')

    // Assert
    expect([failed.status, worked.status, repeated.status]).toEqual([500, 200, 200])
    expect(seen.filter((id) => id === 'evt_x')).toHaveLength(2)
    expect(reads()).toBe(before)
  })

  it('does not run two copies of an event side by side, and takes over from a dead worker', async () => {
    // Arrange
    let release = () => {}
    const onEvent = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          release = resolve
        }),
    )
    const { webhook } = app({ onEvent })

    // Act
    const first = webhook('product.updated', { id: 'prod_1' }, 'evt_1')
    await vi.waitFor(() => expect(onEvent).toHaveBeenCalledTimes(1))
    const second = await webhook('product.updated', { id: 'prod_1' }, 'evt_1')
    vi.setSystemTime(Date.now() + 61_000)
    const takeover = webhook('product.updated', { id: 'prod_1' }, 'evt_1')
    const releaseFirst = release
    await vi.waitFor(() => expect(onEvent).toHaveBeenCalledTimes(2))
    release()
    releaseFirst()

    // Assert
    expect([second.status, second.data.code]).toEqual([409, 'STRIPE_EVENT_IN_PROGRESS'])
    expect((await takeover).status).toBe(200)
    await first
  })

  it('does not let an expired worker failure delete a takeover worker’s completed event', async () => {
    // Arrange
    let failFirst = (_error: Error) => {}
    let calls = 0
    const onEvent = vi.fn(() => {
      calls += 1
      if (calls === 1)
        return new Promise<void>((_resolve, reject) => {
          failFirst = reject
        })
      return undefined
    })
    const { webhook } = app({ onEvent })

    // Act: worker 1 stalls past its lease; worker 2 takes over and succeeds; worker 1 then throws.
    const first = webhook('product.updated', { id: 'prod_1' }, 'evt_race')
    await vi.waitFor(() => expect(onEvent).toHaveBeenCalledTimes(1))
    vi.setSystemTime(Date.now() + 61_000)
    const second = await webhook('product.updated', { id: 'prod_1' }, 'evt_race')
    failFirst(new Error('stale worker failed'))
    await first
    const replay = await webhook('product.updated', { id: 'prod_1' }, 'evt_race')

    // Assert: the completed event stays recorded, so the replay is ignored.
    expect(second.status).toBe(200)
    expect(replay.status).toBe(200)
    expect(onEvent).toHaveBeenCalledTimes(2)
  })

  it('leaves customers of other products in the same Stripe account alone', async () => {
    // Arrange
    const { auth, fake, webhook } = app()
    const foreign = fake.subscribe({
      method: 'POST',
      path: '',
      headers: new Headers(),
      form: new URLSearchParams({ customer: 'cus_other', 'line_items[0][price]': 'price_pro' }),
    })

    // Act
    const { status } = await webhook('customer.subscription.created', foreign)

    // Assert
    expect(status).toBe(200)
    expect(await (await auth.$context).store.count('stripeSubscription')).toBe(0)
  })

  it('finds the subscription behind invoices and Checkout, in new and old API versions', async () => {
    // Arrange
    const { person, buy, webhook, fake } = app()
    const { id } = await buy(await person('ada'), { plan: 'pro' })
    const before = fake.calls('GET', /subscriptions/).length

    // Act
    await webhook('invoice.paid', { parent: { subscription_details: { subscription: id } } })
    await webhook('invoice.payment_failed', { subscription: id })
    await webhook('checkout.session.completed', { subscription: id })
    await webhook('invoice.paid', { parent: null })

    // Assert
    expect(fake.calls('GET', /subscriptions/)).toHaveLength(before + 3)
  })
})
