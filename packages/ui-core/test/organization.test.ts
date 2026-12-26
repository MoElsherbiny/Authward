import { describe, expect, it } from 'vitest'
import {
  acceptInvitationFlow,
  accountMenuFlow,
  createOrganizationFlow,
  initials,
  organizationsFlow,
  safeLogo,
  slug,
  toSlug,
} from '../src'
import { fail, fakeClient, ok } from './fake-client'

const orgs = [
  { id: 'o1', name: 'Acme', slug: 'acme', logo: 'https://cdn.test/a.png' },
  { id: 'o2', name: 'Beta', slug: 'beta', logo: ['javascript', 'alert(1)'].join(':') },
]

describe('organizationsFlow', () => {
  it('lists organizations, marks the open one and drops unsafe logos', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/organization/list', ok(orgs))
    const flow = organizationsFlow(client, { activeOrganizationId: 'o2' })
    // Act
    await flow.load()
    // Assert
    const items = flow.get().items
    expect(items.map((item) => item.active)).toEqual([false, true])
    expect(items[0]?.logo).toBe('https://cdn.test/a.png')
    expect(items[1]?.logo).toBeNull()
  })

  it('switches organization, tells the session, and refuses a malformed id', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/organization/list', ok(orgs))
    client.reply('/organization/list', ok(orgs))
    const flow = organizationsFlow(client)
    await flow.load()
    // Act
    const bad = await flow.setActive('o1/../x')
    const switched = await flow.setActive('o1')
    // Assert
    expect(bad).toBe(false)
    expect(switched).toBe(true)
    const sent = client.requests.filter((r) => r.path === '/organization/set-active')
    expect(sent).toHaveLength(1)
    expect(sent[0]?.body).toEqual({ organizationId: 'o1' })
    expect(client.sessionChanges()).toBe(1)
    expect(flow.get().items[0]?.active).toBe(true)
  })

  it('opens the personal account with null and shows a list error', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/organization/set-active', fail('PERMISSION_DENIED', 403))
    client.reply('/organization/list', fail('NETWORK_ERROR', 0))
    const flow = organizationsFlow(client, { activeOrganizationId: 'o1' })
    // Act
    const denied = await flow.setActive(null)
    await flow.load()
    // Assert
    expect(denied).toBe(false)
    expect(client.requests[0]?.body).toEqual({ organizationId: null })
    expect(flow.get().status).toBe('error')
    expect(flow.get().error?.message).toBe('errors.network')
  })
})

describe('organization helpers', () => {
  it('keeps only plain https logos', () => {
    expect(safeLogo('http://cdn.test/a.png')).toBeNull()
    expect(safeLogo('https://u:p@cdn.test/a.png')).toBeNull()
    expect(safeLogo('nope')).toBeNull()
    expect(safeLogo(`https://cdn.test/${'x'.repeat(2050)}`)).toBeNull()
    expect(safeLogo(undefined)).toBeNull()
  })

  it('builds and checks slugs', () => {
    expect(toSlug('  Café Ünited — Team!  ')).toBe('cafe-united-team')
    expect(toSlug(`${'x'.repeat(47)} y`)).toBe('x'.repeat(47))
    expect(slug('ab')).toBeNull()
    expect(slug('a')).toBe('fields.invalidSlug')
    expect(slug('bad--slug')).toBe('fields.invalidSlug')
    expect(slug('-x')).toBe('fields.invalidSlug')
  })
})

describe('createOrganizationFlow', () => {
  it('fills the slug from the name until the slug is edited, then creates', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/organization/create', ok({ id: 'o9', slug: 'my-team', extra: 'x' }))
    const flow = createOrganizationFlow(client)
    flow.setField('name', 'Acme Labs')
    const followed = flow.get().values.slug
    flow.setField('slug', 'My-Team')
    flow.setField('name', 'Something else')
    // Act
    const created = await flow.submit()
    // Assert
    expect(followed).toBe('acme-labs')
    expect(created).toBe(true)
    expect(client.requests[0]?.body).toEqual({ name: 'Something else', slug: 'my-team' })
    expect(flow.get().step).toBe('done')
    expect(flow.get().data).toEqual({ id: 'o9', slug: 'my-team' })
    expect(flow.get().notice).toBe('notices.organizationCreated')
    expect(client.sessionChanges()).toBe(1)
  })

  it('keeps the open organization when asked and maps a taken slug', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/organization/create', fail('SLUG_TAKEN', 409))
    const flow = createOrganizationFlow(client, { keepCurrentActive: true })
    flow.setField('name', 'Acme')
    // Act
    await flow.submit()
    // Assert
    expect(client.requests[0]?.body).toMatchObject({ keepCurrentActive: true })
    expect(flow.get().error?.message).toBe('errors.slugTaken')
    expect(client.sessionChanges()).toBe(0)
  })

  it('checks the slug before sending and reset lets the slug follow again', async () => {
    // Arrange
    const client = fakeClient()
    const flow = createOrganizationFlow(client)
    flow.setField('name', 'Acme')
    flow.setField('slug', 'a')
    // Act
    await flow.submit()
    flow.reset()
    flow.setField('name', 'New Name')
    // Assert
    expect(client.requests).toHaveLength(0)
    expect(flow.get().values.slug).toBe('new-name')
  })
})

describe('acceptInvitationFlow', () => {
  const pending = { organizationName: 'Acme', role: 'admin', status: 'pending' }

  it('loads a pending invitation and accepts it', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/organization/get-invitation', ok({ ...pending, inviterEmail: 'a@b.test' }))
    const flow = acceptInvitationFlow(client, { invitationId: 'inv_1' })
    // Act
    await flow.load()
    const shown = flow.get().data
    await flow.accept()
    // Assert
    expect(shown).toEqual({ organizationName: 'Acme', role: 'admin', inviterEmail: 'a@b.test' })
    expect(client.requests[0]?.query).toEqual({ invitationId: 'inv_1' })
    expect(client.requests[1]).toMatchObject({
      path: '/organization/accept-invitation',
      body: { invitationId: 'inv_1' },
    })
    expect(flow.get().step).toBe('accepted')
    expect(client.sessionChanges()).toBe(1)
  })

  it('declines without changing the session', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/organization/get-invitation', ok(pending))
    const flow = acceptInvitationFlow(client, { invitationId: 'inv_1' })
    await flow.load()
    // Act
    await flow.reject()
    // Assert
    expect(flow.get().data?.inviterEmail).toBeNull()
    expect(flow.get().step).toBe('rejected')
    expect(client.sessionChanges()).toBe(0)
  })

  it('treats malformed ids, used invitations and errors as invalid', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/organization/get-invitation', ok({ ...pending, status: 'accepted' }))
    client.reply('/organization/get-invitation', fail('INVITATION_NOT_FOUND', 404))
    const malformed = acceptInvitationFlow(client, { invitationId: '../x' })
    const used = acceptInvitationFlow(client, { invitationId: 'inv_2' })
    const missing = acceptInvitationFlow(client, { invitationId: 'inv_3' })
    // Act
    const loaded = await malformed.load()
    await malformed.accept()
    await used.load()
    await missing.load()
    // Assert
    expect(loaded).toBe(false)
    expect(malformed.get().step).toBe('invalid')
    expect(used.get().step).toBe('invalid')
    expect(missing.get().step).toBe('invalid')
    expect(client.requests.map((r) => r.path)).toEqual([
      '/organization/get-invitation',
      '/organization/get-invitation',
    ])
  })

  it('shows an accept error and stays ready', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/organization/get-invitation', ok(pending))
    client.reply('/organization/accept-invitation', fail('ORGANIZATION_TWO_FACTOR_REQUIRED', 403))
    const flow = acceptInvitationFlow(client, { invitationId: 'inv_1' })
    await flow.load()
    // Act
    await flow.accept()
    // Assert
    expect(flow.get().step).toBe('ready')
    expect(flow.get().error?.message).toBe('errors.orgTwoFactor')
  })
})

describe('accountMenuFlow', () => {
  it('signs out on the server, then tells the session', async () => {
    // Arrange
    const client = fakeClient()
    const flow = accountMenuFlow(client)
    // Act
    await flow.signOut()
    // Assert
    expect(client.requests[0]?.path).toBe('/sign-out')
    expect(flow.get().step).toBe('signedOut')
    expect(client.sessionChanges()).toBe(1)
  })

  it('stays signed in when the server refuses', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/sign-out', fail('NETWORK_ERROR', 0))
    const flow = accountMenuFlow(client)
    // Act
    await flow.signOut()
    // Assert
    expect(flow.get().step).toBe('signedIn')
    expect(flow.get().error?.message).toBe('errors.network')
    expect(client.sessionChanges()).toBe(0)
  })

  it('makes initials from a name or an email', () => {
    expect(initials('Ada  Lovelace King')).toBe('AL')
    expect(initials('  ', 'zoe@a.test')).toBe('Z')
    expect(initials('محمد علي')).toBe('مع')
    expect(initials(null, null)).toBe('?')
  })
})
