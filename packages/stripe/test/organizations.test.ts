import { describe, expect, it } from 'vitest'
import { billingFor } from '../src/billing'
import { type LeavingMembers, stripeUserDeletion } from '../src/deletion'
import { resolveStripe } from '../src/settings'
import { WEBHOOK_SECRET } from './fake-stripe'
import { app, PLANS } from './fixture'

/** An organization of Ada and Bob on the per-member plan. */
async function scene(options: Parameters<typeof app>[0] = {}) {
  const world = app(options)
  const ada = await world.person('ada')
  const bob = await world.person('bob')
  const organizationId = await world.team(ada)
  await world.auth.api.addMember({ body: { organizationId, userId: bob.id, role: 'member' } })
  const subscription = await world.buy(ada, { plan: 'team', organizationId })
  await world.settle()
  const quantity = () => subscription.items.data[0]?.quantity
  return { ...world, ada, bob, organizationId, subscription, quantity }
}

describe('organization billing', () => {
  it('bills for each member and follows them', async () => {
    // Arrange
    const { auth, person, ada, bob, organizationId, quantity, settle, events } = await scene()
    const atFirst = quantity()
    const people = await Promise.all(['cyd', 'dee', 'eli'].map(person))

    // Act
    await Promise.all(
      people.map(({ id }) =>
        auth.api.addMember({ body: { organizationId, userId: id, role: 'member' } }),
      ),
    )
    await settle()
    const grown = quantity()
    await bob.call('/organization/leave', { organizationId })
    await settle()
    const left = quantity()
    await people[0]?.call('/delete-user', { password: 'correct horse battery' })
    await settle()

    // Assert
    expect([atFirst, grown, left, quantity()]).toEqual([2, 5, 4, 3])
    const { data } = await ada.call(`/stripe/entitlements?organizationId=${organizationId}`)
    expect(data).toMatchObject({ plan: 'team', seats: 3, limits: { projects: null } })
    expect(events.at(-1)).toMatchObject({
      type: 'stripe.subscription-changed',
      detail: { organizationId, seats: 3 },
    })
  })

  it('settles on the right number when two changes reach Stripe in the wrong order', async () => {
    // Arrange
    const { auth, person, organizationId, quantity, settle, fake } = await scene()
    const [cyd, dee] = [await person('cyd'), await person('dee')]
    const add = (id: string) =>
      auth.api.addMember({ body: { organizationId, userId: id, role: 'member' } })
    let slow = true
    // The first change is sent, but only reaches Stripe after the second one.
    fake.beforeRequest = async ({ path }) => {
      if (!(slow && path.startsWith('/v1/subscription_items'))) return
      slow = false
      await add(dee.id)
      await new Promise((resolve) => setTimeout(resolve, 50))
    }

    // Act
    await add(cyd.id)
    await settle()

    // Assert
    expect(quantity()).toBe(4)
  })

  it('lets members look, and only owners and admins change anything', async () => {
    // Arrange
    const { ada, bob, organizationId } = await scene()

    // Act
    const reads = await bob.call(`/stripe/subscriptions?organizationId=${organizationId}`)
    const refused = await bob.call('/stripe/cancel', { organizationId })
    const allowed = await ada.call('/stripe/cancel', { organizationId })

    // Assert
    expect(reads.data).toHaveLength(1)
    expect([refused.status, refused.data.code]).toEqual([403, 'STRIPE_NOT_ALLOWED'])
    expect(allowed.data.cancelAtPeriodEnd).toBe(true)
  })
})

describe('deletion', () => {
  it('ends an organization’s subscription when the organization is deleted', async () => {
    // Arrange
    const { auth, ada, organizationId, subscription, settle } = await scene()

    // Act
    await ada.call('/organization/delete', { organizationId })
    await settle()

    // Assert
    expect(subscription.status).toBe('canceled')
    expect(await (await auth.$context).store.count('stripeSubscription')).toBe(0)
  })

  it('ends a user’s subscription with their account, or keeps both when Stripe fails', async () => {
    // Arrange
    const { auth, person, buy, fake } = app()
    const ada = await person('ada')
    const subscription = await buy(ada, { plan: 'pro' })
    const { store } = await auth.$context
    fake.failures.push(500, 500, 500)

    // Act
    const failed = await ada.call('/delete-user', { password: 'correct horse battery' })
    const kept = [subscription.status, await store.count('user')]
    const worked = await ada.call('/delete-user', { password: 'correct horse battery' })

    // Assert
    expect(failed.data.code).toBe('STRIPE_REQUEST_FAILED')
    expect(kept).toEqual(['trialing', 1])
    expect(worked.status).toBe(200)
    expect(subscription.status).toBe('canceled')
    expect(fake.customers.size).toBe(1)
    for (const model of ['user', 'stripeCustomer', 'stripeSubscription'])
      expect(await store.count(model)).toBe(0)
  })

  it('deletes the customer too, or leaves Stripe alone, as onDelete says', async () => {
    // Arrange
    const results: unknown[] = []
    for (const onDelete of ['delete-customer', 'keep'] as const) {
      const { person, buy, fake } = app({ onDelete })
      const ada = await person('ada')
      const subscription = await buy(ada, { plan: 'pro' })

      // Act
      await ada.call('/delete-user', { password: 'correct horse battery' })
      results.push([subscription.status, fake.customers.size])
    }

    // Assert
    expect(results).toEqual([
      ['canceled', 0],
      ['trialing', 1],
    ])
  })

  it('does not leak leaving-member entries when closeBilling fails', async () => {
    // Arrange
    const { auth, ada, fake } = await scene()
    const context = await auth.$context
    const leaving: LeavingMembers = new Map()
    const billingOf = billingFor(
      resolveStripe({
        apiKey: 'sk_test_1',
        fetch: fake.fetch,
        webhookSecret: WEBHOOK_SECRET,
        plans: PLANS,
      }),
    )
    const deletion = stripeUserDeletion(billingOf, leaving)
    await context.store.create('stripeSubscription', {
      referenceType: 'user',
      referenceId: ada.id,
      customerId: 'cus_fail',
      stripeSubscriptionId: 'sub_fail',
      itemId: 'si_fail',
      priceId: 'price_pro',
      plan: 'pro',
      interval: 'month',
      status: 'active',
      seats: 1,
      periodStart: null,
      periodEnd: null,
      trialStart: null,
      trialEnd: null,
      cancelAtPeriodEnd: false,
      endedAt: null,
      syncVersion: 0,
      seatVersion: 0,
    })
    fake.failures.push(500, 500, 500)

    // Act & Assert
    await expect(
      deletion.run({ id: ada.id } as never, { store: context.store, context } as never),
    ).rejects.toThrow()
    expect(leaving.size).toBe(0)
  })
})

describe('syncStripe', () => {
  it('puts right what lost messages left wrong', async () => {
    // Arrange
    const { auth, organizationId, subscription, quantity, person, buy, webhook } = await scene()
    const { store } = await auth.$context
    const cyd = await person('cyd')
    const own = await buy(cyd, { plan: 'pro' })
    await store.create('member', { organizationId, userId: cyd.id, role: 'member' })
    Object.assign(own, { status: 'canceled' })

    // Act
    const first = await auth.api.syncStripe()
    const seats = quantity()
    await store.deleteMany('organization', [])
    const second = await auth.api.syncStripe()
    await webhook('customer.deleted', { id: own.customer })

    // Assert
    expect(first).toEqual({ checked: 2, seatsChanged: 1, closed: 0, failed: 0 })
    expect(seats).toBe(3)
    expect(second).toEqual({ checked: 0, seatsChanged: 0, closed: 1, failed: 0 })
    expect(subscription.status).toBe('canceled')
    expect(await store.count('stripeCustomer')).toBe(0)
  })
})
