import { seal } from '@authward/core'
import { expect, it } from 'vitest'
import { StoreCacheProvider } from '../src/cache'
import { parseIdpMetadata } from '../src/metadata'
import { connectionFor } from '../src/resolve'
import { resolveSaml } from '../src/settings'
import { issueTicket, redeemTicket } from '../src/ticket'
import { Browser, samlApp } from './fixtures/app'

it('accepts configured SSO limits and rejects invalid timing options', () => {
  const settings = resolveSaml({
    clockSkew: 0,
    maxAssertionAge: 60,
    membershipLimit: 50,
    maximumConnections: 2,
    defaultRole: 'member',
    assignableRoles: ['member'],
    disableSignUp: true,
  })
  expect(settings).toMatchObject({
    clockSkewMs: 0,
    maxAssertionAgeMs: 60000,
    membershipLimit: 50,
    maximumConnections: 2,
    disableSignUp: true,
  })
  for (const options of [{ clockSkew: 301 }, { maxAssertionAge: 59 }, { maxAssertionAge: 60.5 }])
    expect(() => resolveSaml(options)).toThrow()
})

it('selects an active connection by slug and distinguishes ambiguous from absent choices', async () => {
  const app = await samlApp()
  const { organizationId, connection } = await app.setUp()
  const context = await app.auth.$context
  const bySlug = { organizationSlug: 'acme' }
  expect((await connectionFor(context, bySlug)).id).toBe(connection.id)
  await app.connect(organizationId, { providerId: 'second' })
  await expect(connectionFor(context, bySlug)).rejects.toMatchObject({
    code: 'SAML_CHOOSE_CONNECTION',
  })
  expect((await connectionFor(context, { ...bySlug, providerId: 'acme' })).id).toBe(connection.id)
  await app.auth.api.updateSamlConnection({ body: { id: connection.id, enabled: false } })
  await expect(connectionFor(context, { providerId: 'acme' })).rejects.toMatchObject({
    code: 'SAML_NOT_FOUND',
  })
  expect((await connectionFor(context, bySlug)).providerId).toBe('second')
})

it('reports absent configuration consistently after deletion', async () => {
  const app = await samlApp()
  const { connection } = await app.setUp()
  const context = await app.auth.$context
  const body = { id: connection.id }
  await app.auth.api.deleteSamlConnection({ body })
  expect(await app.auth.api.deleteSamlConnection({ body })).toEqual({ status: false })
  await expect(
    app.auth.api.updateSamlConnection({ body: { ...body, name: 'Updated' } }),
  ).rejects.toMatchObject({ code: 'SAML_NOT_FOUND' })
  for (const criteria of [
    { organizationSlug: 'acme' },
    { organizationSlug: 'absent' },
    { providerId: 'missing' },
    {},
  ]) {
    await expect(connectionFor(context, criteria)).rejects.toMatchObject({ code: 'SAML_NOT_FOUND' })
  }
})

it('shares request state across readers on one connection only', async () => {
  const { auth } = await samlApp()
  const ctx = await auth.$context
  const a = new StoreCacheProvider(ctx, 'first')
  const b = new StoreCacheProvider(ctx, 'first')
  const other = new StoreCacheProvider(ctx, 'second')
  const key = crypto.randomUUID()
  await a.saveAsync(key, 'created')
  expect(await b.getAsync(key)).toBeTruthy()
  expect(await other.getAsync(key)).toBeNull()
  expect(await b.removeAsync(key)).toBeTruthy()
  expect(await a.getAsync(key)).toBeNull()
  expect(await a.removeAsync(key)).toBeNull()
})

it('requires a complete metadata document and one provider', () => {
  const ns = 'urn:oasis:names:tc:SAML:2.0:metadata'
  const entity = '<EntityDescriptor entityID="test"><IDPSSODescriptor/></EntityDescriptor>'
  for (const content of [entity, entity + entity, '<EntityDescriptor/>', '']) {
    expect(() =>
      parseIdpMetadata(`<EntitiesDescriptor xmlns="${ns}">${content}</EntitiesDescriptor>`),
    ).toThrow()
  }
})

it('returns a missing provider response when metadata is unavailable', async () => {
  const app = await samlApp()
  const res = await new Browser(app.auth).call('/saml/metadata/absent')
  expect(res.status).toBe(404)
  await expect(app.connect('missing-organization')).rejects.toMatchObject({
    code: 'SAML_NOT_FOUND',
  })
})
it('handles a connection switch and refuses inconsistent organization selection', async () => {
  const app = await samlApp()
  await app.setUp()
  const other = await app.organizationOf('Other', 'operator@other.test')
  const ctx = await app.context()
  await expect(
    connectionFor(ctx, { organizationSlug: 'other', providerId: 'acme' }),
  ).rejects.toMatchObject({ code: 'SAML_NOT_FOUND' })
  await app.connect(other, { providerId: 'another' })
  expect(
    (await connectionFor(ctx, { organizationSlug: 'other', providerId: 'another' })).organizationId,
  ).toBe(other)
})
it('keeps one assertion record for concurrent saves and ignores absent request ids', async () => {
  const app = await samlApp()
  const cache = new StoreCacheProvider(await app.context(), 'test')
  expect(await cache.removeAsync(null)).toBeNull()
  const id = crypto.randomUUID()
  const expiry = Date.now() + 60000
  const results = await Promise.all([
    cache.saveIfAbsentAsync(id, '', expiry),
    cache.saveIfAbsentAsync(id, '', expiry),
  ])
  expect(results.sort()).toEqual([false, true])
})

it('confines tickets to a connection and admits just one concurrent completion', async () => {
  const { auth } = await samlApp()
  const ctx = await auth.$context
  const result = {
    connectionId: 'a',
    subject: 'u',
    email: undefined,
    name: undefined,
    groups: [],
    inResponseTo: undefined,
    relay: undefined,
    nameId: undefined,
    nameIdFormat: undefined,
    nameQualifier: undefined,
    spNameQualifier: undefined,
    sessionIndex: undefined,
  }
  const ticket = await issueTicket(ctx, result)
  const refused = { code: 'SAML_INVALID_RESPONSE' }
  await expect(redeemTicket(ctx, 'b', ticket)).rejects.toMatchObject(refused)
  const attempts = await Promise.allSettled([
    redeemTicket(ctx, 'a', ticket),
    redeemTicket(ctx, 'a', ticket),
  ])
  expect(attempts.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
  await expect(redeemTicket(ctx, 'a', '')).rejects.toMatchObject(refused)
  const malformed = await seal(ctx, 'saml-ticket', '{')
  await expect(redeemTicket(ctx, 'a', malformed)).rejects.toMatchObject(refused)
  const later = { ...ctx, now: () => new Date(ctx.now().getTime() + 700000) }
  await expect(redeemTicket(later, 'a', await issueTicket(ctx, result))).rejects.toMatchObject(
    refused,
  )
  const cache = new StoreCacheProvider(ctx, 'a')
  await cache.saveAsync('one', 'unused')
  expect(await new StoreCacheProvider(later, 'a').getAsync('one')).toBeNull()
})
