import { describe, expect, it } from 'vitest'
import { scimAuth } from '../fixtures/scim'

const eq = (field: string, value: unknown) => [{ field, value }]

describe('scim security: off-domain email filter oracle', () => {
  it('does not confirm an off-domain email via emails eq filters', async () => {
    // Arrange
    const app = scimAuth()
    const { token } = await app.setUp()
    const john = await app.person('john@acme.com')
    await app.call(token, '/Users', 'POST', app.oktaUser('john@acme.com'))
    await app.call(token, '/Users', 'POST', app.oktaUser('grace@acme.com'))
    const { store } = await app.auth.$context
    await store.update('user', eq('id', john.id), { email: 'john.private@gmail.com' })

    // Act
    const byEmails = await app.call(
      token,
      `/Users?filter=${encodeURIComponent('emails eq "john.private@gmail.com"')}`,
    )
    const byValue = await app.call(
      token,
      `/Users?filter=${encodeURIComponent('emails.value eq "john.private@gmail.com"')}`,
    )
    const onDomain = await app.call(
      token,
      `/Users?filter=${encodeURIComponent('emails.value eq "grace@acme.com"')}`,
    )

    // Assert
    expect(byEmails.status).toBe(200)
    expect(byEmails.data.totalResults).toBe(0)
    expect(byEmails.data.Resources).toEqual([])
    expect(byValue.status).toBe(200)
    expect(byValue.data.totalResults).toBe(0)
    expect(byValue.data.Resources).toEqual([])
    expect(onDomain.data.totalResults).toBe(1)
  })
})
