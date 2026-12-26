import type { AuthPlugin } from '@authward/core'
import { describe, expect, it } from 'vitest'
import * as plugins from '../../src/index'
import type { PrivacyOptions } from '../../src/privacy/types'
import { Browser, PASSWORD, pluginAuth } from '../fixtures/harness'

const ORG = { organizationId: 'org-1' }

/** Every plugin whose tables name people without a foreign key. */
function everything(options: PrivacyOptions = {}, extra: Parameters<typeof pluginAuth>[1] = {}) {
  return pluginAuth(
    [
      plugins.auditLog(),
      plugins.admin(),
      plugins.organization(),
      plugins.webhooks({ resolveHost: null, fetch: async () => new Response() }),
      plugins.privacy(options),
    ],
    { user: { deleteUser: { enabled: true } }, ...extra },
  )
}

async function person(auth: ReturnType<typeof everything>['auth'], name: string) {
  const browser = new Browser(auth)
  const email = `${name}@example.com`
  const { data } = await browser.json<{ user: { id: string } }>('/sign-up/email', {
    body: { name, email, password: PASSWORD },
  })
  const { store } = await auth.$context
  await store.updateMany('user', [{ field: 'email', value: email }], { emailVerified: true })
  return { id: data.user.id, email, browser, store }
}

/** Ada and Bob, with a row about each in every table that has no foreign key. */
async function scene(options?: PrivacyOptions, extra?: Parameters<typeof pluginAuth>[1]) {
  const app = everything(options, extra)
  const ada = await person(app.auth, 'ada')
  const bob = await person(app.auth, 'bob')
  const { store } = ada
  await store.create('organization', { id: 'org-1', name: 'Acme', slug: 'acme', createdBy: ada.id })
  const later = new Date(Date.now() + 86_400_000)
  const invite = { ...ORG, role: 'member', status: 'pending', expiresAt: later }
  await store.create('invitation', { ...invite, email: ada.email, inviterId: bob.id })
  await store.create('invitation', { ...invite, email: 'new@example.com', inviterId: ada.id })
  for (const subjectType of ['user', 'team'])
    await store.create('relationship', {
      ...ORG,
      objectType: 'doc',
      objectId: subjectType,
      relation: 'viewer',
      subjectType,
      subjectId: ada.id,
    })
  const session = { expiresAt: later }
  await store.create('impersonation', {
    ...session,
    sessionId: 's1',
    adminId: ada.id,
    userId: bob.id,
  })
  await store.create('impersonation', {
    ...session,
    sessionId: 's2',
    adminId: bob.id,
    userId: ada.id,
  })
  const endpoint = await store.create<{ id: string }>('webhookEndpoint', {
    organizationId: null,
    url: 'https://hooks.example.com',
    events: ['*'],
    enabled: true,
    secret: 'x',
    secretStart: 'x',
  })
  for (const [userId, actorId] of [
    [ada.id, null],
    [bob.id, ada.id],
    [bob.id, null],
  ])
    await store.create('webhookDelivery', {
      endpointId: endpoint?.id,
      eventType: 'user.updated',
      userId,
      actorId,
      payload: { data: { userId, actorId } },
      status: 'succeeded',
      attempts: 1,
    })
  await store.deleteMany('webhookEndpoint', [])
  return { ...app, ada, bob, store }
}

/** Models that still hold a text anywhere. */
async function mentioning(app: Awaited<ReturnType<typeof scene>>, text: string): Promise<string[]> {
  const models: string[] = []
  for (const model of Object.keys(app.auth.schema))
    if (JSON.stringify(await app.store.findMany(model)).includes(text)) models.push(model)
  return models
}

describe('privacy over every plugin table', () => {
  it.each(['delete', 'anonymize'] as const)('leaves no trace of the person: %s', async (mode) => {
    // Arrange
    const app = await scene()

    // Act
    const result = await app.auth.api.eraseUser({ body: { userId: app.ada.id, mode } })

    // Assert
    expect(result.deleted).toMatchObject({ invitation: 1, relationship: 1, webhookDelivery: 2 })
    // The other relationship belongs to a team that happens to have the same id.
    const left = mode === 'delete' ? ['relationship'] : ['user', 'relationship']
    expect(await mentioning(app, app.ada.id)).toEqual(left)
    expect(await mentioning(app, app.ada.email)).toEqual([])
    expect(await app.store.count('impersonation')).toBe(0)
    expect(await app.store.count('webhookDelivery')).toBe(1)
    expect((await app.auth.api.verifyAuditLog({ query: {} })).valid).toBe(true)
  })

  it('exports those rows, without the ids and addresses of other people', async () => {
    // Arrange
    const app = await scene()

    // Act
    const { records, truncated } = await app.auth.api.exportUserData({
      body: { userId: app.ada.id },
    })

    // Assert
    expect(Object.keys(records)).toEqual(
      expect.arrayContaining(['invitation', 'relationship', 'impersonation']),
    )
    expect(records.relationship).toHaveLength(1)
    expect(records.webhookDelivery).toBeUndefined()
    expect(JSON.stringify(records)).not.toContain(app.bob.id)
    expect(JSON.stringify(records)).not.toContain('new@example.com')
    expect(truncated).toEqual([])
  })

  it('runs the delete hooks, and undoes everything when one step fails', async () => {
    // Arrange
    const calls: string[] = []
    const deleteUser = {
      enabled: true,
      beforeDelete: () => void calls.push('before'),
      afterDelete: () => void calls.push('after'),
    }
    const app = await scene({}, { user: { deleteUser } })
    const broken = await scene({
      onErase: async ({ user, store }) => {
        await store.deleteMany('account', [{ field: 'userId', value: user.id }])
        throw new Error('billing is down')
      },
    })

    // Act
    await app.auth.api.eraseUser({ body: { userId: app.ada.id, actorId: 'admin-1' } })
    const failed = broken.auth.api.eraseUser({ body: { userId: broken.ada.id } })

    // Assert
    await expect(failed).rejects.toBeDefined()
    expect(calls).toEqual(['before', 'after'])
    expect(app.events.filter((event) => event.type.startsWith('user.d'))).toMatchObject([
      { type: 'user.deleted', userId: app.ada.id, actorId: 'admin-1' },
    ])
    const mine = [{ field: 'userId', value: broken.ada.id }]
    expect(await broken.store.count('account', mine)).toBe(1)
    expect(await broken.store.count('user')).toBe(2)
    expect(broken.events.map((event) => event.type)).not.toContain('user.erased')
  })

  it('refuses a plugin order that would leave the last audit row with the user id', () => {
    // Act and assert
    expect(() => pluginAuth([plugins.privacy(), plugins.auditLog()])).toThrow(/audit-log/)
  })
})

describe('plugin schemas', () => {
  it('mark every field that names a person', () => {
    // Arrange
    const all = [
      plugins.admin(),
      plugins.apiKey(),
      plugins.auditLog(),
      plugins.deviceAuthorization({
        clients: { cli: { name: 'CLI' } },
        verificationURI: '/device',
      }),
      plugins.organization(),
      plugins.privacy(),
      plugins.riskChecks(),
      plugins.scim(),
      plugins.sso(),
      plugins.ssoSetup(),
      plugins.trustedDevices(),
      plugins.twoFactor(),
      plugins.webhooks(),
    ] as readonly AuthPlugin[]
    const person = /(user|admin|actor|inviter|owner|subject|member)Id$|(By|^email)$/

    // Act
    const unmarked = all.flatMap(({ schema = {} }) =>
      Object.entries(schema)
        .filter(([model]) => model !== 'user')
        .flatMap(([model, { fields = {} }]) =>
          Object.entries(fields)
            .filter(([name, spec]) => person.test(name) && !spec.references && !spec.personal)
            .map(([name]) => `${model}.${name}`),
        ),
    )

    // Assert
    // `disabledBy` is a role such as `operator`, not a person.
    expect(unmarked).toEqual(['apiKey.disabledBy'])
  })
})
