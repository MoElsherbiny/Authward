import { describe, expect, it } from 'vitest'
import { PATCH_URN, scimAuth } from '../fixtures/scim'

type Resource = { id: string; userName: string; active: boolean; emails: { value: string }[] }

describe('scim users', () => {
  it('creates a user in the organization and answers with the resource and its location', async () => {
    // Arrange
    const { call, setUp, oktaUser, members, events } = scimAuth()
    const { token, organizationId } = await setUp()

    // Act
    const created = await call(token, '/Users', 'POST', oktaUser('ada.lovelace@acme.com'))

    // Assert
    const resource = created.data as unknown as Resource
    expect(created.status).toBe(201)
    expect(created.headers.get('content-type')).toContain('application/scim+json')
    expect(created.headers.get('location')).toBe(
      `http://app.test/api/auth/scim/v2/Users/${resource.id}`,
    )
    expect(resource).toMatchObject({
      userName: 'ada.lovelace@acme.com',
      active: true,
      displayName: 'Ada Lovelace',
      externalId: 'okta-ada.lovelace@acme.com',
    })
    const roles = (await members(organizationId)).find((m) => m.userId === resource.id)
    expect(roles?.role).toBe('member')
    expect(events.map((e) => e.type)).toContain('scim.user-provisioned')
  })

  it('gets, replaces and lists a user, and filters by userName', async () => {
    // Arrange
    const { call, setUp, oktaUser } = scimAuth()
    const { token } = await setUp()
    const created = await call(token, '/Users', 'POST', oktaUser('ada.lovelace@acme.com'))
    await call(token, '/Users', 'POST', oktaUser('grace.hopper@acme.com'))
    const id = String(created.data.id)

    // Act
    const got = await call(token, `/Users/${id}`)
    const replaced = await call(
      token,
      `/Users/${id}`,
      'PUT',
      oktaUser('ada.lovelace@acme.com', { displayName: 'Countess Ada' }),
    )
    const all = await call(token, '/Users?startIndex=1&count=1')
    const filtered = await call(
      token,
      `/Users?filter=${encodeURIComponent('userName eq "ADA.lovelace@acme.com"')}`,
    )
    const byEmail = await call(
      token,
      `/Users?filter=${encodeURIComponent('emails.value eq "grace.hopper@acme.com"')}`,
    )

    // Assert
    expect(got.status).toBe(200)
    expect(replaced.data.displayName).toBe('Countess Ada')
    expect(all.data).toMatchObject({ totalResults: 2, itemsPerPage: 1, startIndex: 1 })
    expect(filtered.data.totalResults).toBe(1)
    expect((filtered.data.Resources as Resource[])[0]?.id).toBe(id)
    expect((byEmail.data.Resources as Resource[])[0]?.userName).toBe('grace.hopper@acme.com')
  })

  it('refuses a filter it cannot run with a SCIM error', async () => {
    // Arrange
    const { call, setUp } = scimAuth()
    const { token } = await setUp()

    // Act
    const answer = await call(token, `/Users?filter=${encodeURIComponent('title co "x"')}`)

    // Assert
    expect(answer.status).toBe(400)
    expect(answer.data).toMatchObject({ scimType: 'invalidFilter', status: '400' })
  })

  it('deactivates a user with an Entra style patch, ends their sessions and blocks sign-in', async () => {
    // Arrange
    const { call, setUp, oktaUser, person, passwordSignIn, sessionsOf, events } = scimAuth()
    const { token } = await setUp()
    const ada = await person('ada.lovelace@acme.com')
    const created = await call(token, '/Users', 'POST', oktaUser('ada.lovelace@acme.com'))
    expect(created.data.id).toBe(ada.id)
    expect((await sessionsOf(ada.id)).length).toBeGreaterThan(0)

    // Act
    const patched = await call(token, `/Users/${ada.id}`, 'PATCH', {
      schemas: [PATCH_URN],
      Operations: [{ op: 'Replace', path: 'active', value: 'False' }],
    })
    const blocked = await passwordSignIn('ada.lovelace@acme.com')

    // Assert
    expect(patched.data.active).toBe(false)
    expect(await sessionsOf(ada.id)).toHaveLength(0)
    expect(blocked.status).toBe(403)
    expect(blocked.data).toMatchObject({ code: 'SIGN_IN_BLOCKED' })
    expect(events.find((e) => e.type === 'scim.user-deactivated')).toMatchObject({
      userId: ada.id,
    })
  })

  it('lets a reactivated user sign in again', async () => {
    // Arrange
    const { call, setUp, oktaUser, person, passwordSignIn } = scimAuth()
    const { token } = await setUp()
    const ada = await person('ada.lovelace@acme.com')
    await call(token, '/Users', 'POST', oktaUser('ada.lovelace@acme.com', { active: false }))

    // Act
    const before = await passwordSignIn('ada.lovelace@acme.com')
    await call(token, `/Users/${ada.id}`, 'PATCH', {
      schemas: [PATCH_URN],
      Operations: [{ op: 'replace', value: { active: true } }],
    })
    const after = await passwordSignIn('ada.lovelace@acme.com')

    // Assert
    expect(before.status).toBe(403)
    expect(after.status).toBe(200)
  })

  it('deletes a user: membership and sessions go, the account stays blocked', async () => {
    // Arrange
    const { call, setUp, oktaUser, person, members, sessionsOf, passwordSignIn } = scimAuth()
    const { token, organizationId } = await setUp()
    const ada = await person('ada.lovelace@acme.com')
    await call(token, '/Users', 'POST', oktaUser('ada.lovelace@acme.com'))

    // Act
    const removed = await call(token, `/Users/${ada.id}`, 'DELETE')
    const gone = await call(token, `/Users/${ada.id}`)
    const blocked = await passwordSignIn('ada.lovelace@acme.com')

    // Assert
    expect(removed.status).toBe(204)
    expect(gone.status).toBe(404)
    expect((await members(organizationId)).some((m) => m.userId === ada.id)).toBe(false)
    expect(await sessionsOf(ada.id)).toHaveLength(0)
    expect(blocked.status).toBe(403)
  })

  it('provisions a deleted user again', async () => {
    // Arrange
    const { call, setUp, oktaUser } = scimAuth()
    const { token } = await setUp()
    const first = await call(token, '/Users', 'POST', oktaUser('ada.lovelace@acme.com'))
    await call(token, `/Users/${String(first.data.id)}`, 'DELETE')

    // Act
    const again = await call(token, '/Users', 'POST', oktaUser('ada.lovelace@acme.com'))

    // Assert
    expect(again.status).toBe(201)
    expect(again.data.id).toBe(first.data.id)
  })

  it('patches names and emails with paths, and ignores attributes it does not keep', async () => {
    // Arrange
    const { call, setUp, oktaUser } = scimAuth({ allowEmailChange: true })
    const { token } = await setUp()
    const created = await call(token, '/Users', 'POST', oktaUser('ada.lovelace@acme.com'))
    const id = String(created.data.id)

    // Act
    const patched = await call(token, `/Users/${id}`, 'PATCH', {
      schemas: [PATCH_URN],
      Operations: [
        { op: 'replace', path: 'name.givenName', value: 'Augusta' },
        { op: 'replace', path: 'emails[type eq "work"].value', value: 'augusta@acme.com' },
        { op: 'replace', path: 'userName', value: 'augusta@acme.com' },
        { op: 'add', path: 'title', value: 'Countess' },
        { op: 'remove', path: 'externalId' },
      ],
    })

    // Assert
    expect(patched.status).toBe(200)
    expect(patched.data).toMatchObject({
      userName: 'augusta@acme.com',
      displayName: 'Augusta Lovelace',
    })
    expect((patched.data.emails as { value: string }[])[0]?.value).toBe('augusta@acme.com')
    expect(patched.data.externalId).toBeUndefined()
  })
})
