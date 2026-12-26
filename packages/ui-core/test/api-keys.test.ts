import { describe, expect, it } from 'vitest'
import { apiKeysFlow, createApiKeyFlow } from '../src'
import { fail, fakeClient, ok } from './fake-client'

describe('apiKeysFlow', () => {
  const key = {
    id: 'k1',
    name: 'CI',
    start: 'ag_ab',
    enabled: true,
    expiresAt: null,
    lastUsedAt: '2026-12-01T00:00:00Z',
  }

  it('lists keys, turns one off, rotates and deletes', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/api-key/list', ok({ apiKeys: [key, { ...key, id: 'k2', lastUsedAt: 'x' }] }))
    client.reply('/api-key/rotate', ok({ key: 'ag_new_secret', apiKey: {} }))
    const flow = apiKeysFlow(client)
    await flow.load()
    const listed = flow.get().items
    // Act
    await flow.setEnabled('k1', false)
    const offNotice = flow.get().notice
    const secret = await flow.rotate('k1')
    await flow.remove('k2')
    // Assert
    expect(listed[1]?.lastUsedAt).toBeNull()
    expect(listed[0]?.lastUsedAt?.toISOString()).toBe('2026-12-01T00:00:00.000Z')
    expect(offNotice).toBe('notices.keyDisabled')
    expect(secret).toBe('ag_new_secret')
    expect(JSON.stringify(flow.get())).not.toContain('ag_new_secret')
    expect(client.requests.find((r) => r.path === '/api-key/delete')?.body).toEqual({
      keyId: 'k2',
    })
  })

  it('returns no secret when rotation fails and turns a key on', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/api-key/rotate', fail('API_KEY_NOT_FOUND', 404))
    const flow = apiKeysFlow(client)
    // Act
    const secret = await flow.rotate('k1')
    await flow.setEnabled('k1', true)
    // Assert
    expect(secret).toBeNull()
    expect(flow.get().notice).toBe('notices.keyEnabled')
  })
})

describe('createApiKeyFlow', () => {
  it('creates a key with a lifetime from the list and forgets it on dismiss', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/api-key/create', ok({ key: 'ag_secret', apiKey: { id: 'k1' } }))
    const flow = createApiKeyFlow(client)
    flow.setField('name', ' Deploy bot ')
    flow.setField('expiresInDays', '90')
    // Act
    await flow.submit()
    const created = flow.get()
    flow.dismiss()
    // Assert
    expect(client.requests[0]?.body).toEqual({ name: 'Deploy bot', expiresIn: 90 * 86_400 })
    expect(created.step).toBe('created')
    expect(created.data?.key).toBe('ag_secret')
    expect(flow.get().step).toBe('form')
    expect(flow.get().data).toBeNull()
  })

  it('sends no expiry for 0 and refuses other lifetimes or long names', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/api-key/create', ok({ apiKey: {} }))
    const flow = createApiKeyFlow(client)
    flow.setField('name', 'x'.repeat(65))
    flow.setField('expiresInDays', '3')
    // Act
    await flow.submit()
    const errors = flow.get().fieldErrors
    flow.setField('name', 'Forever')
    flow.setField('expiresInDays', '0')
    await flow.submit()
    // Assert
    expect(errors).toMatchObject({ name: 'fields.nameTooLong', expiresInDays: 'fields.invalid' })
    expect(client.requests[0]?.body).toEqual({ name: 'Forever', expiresIn: null })
    expect(flow.get().step).toBe('form')
    expect(flow.get().error?.message).toBe('errors.generic')
  })
})
