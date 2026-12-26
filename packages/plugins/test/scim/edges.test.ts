import { describe, expect, it } from 'vitest'
import { PATCH_URN, scimAuth, USER_URN } from '../fixtures/scim'

describe('scim edge cases', () => {
  it('reads Entra style values and refuses ones it cannot read', async () => {
    // Arrange
    const { call, setUp } = scimAuth()
    const { token } = await setUp()
    const entra = {
      schemas: [USER_URN],
      userName: 'Grace.Hopper@ACME.com',
      active: 'True',
      name: { formatted: 'Rear Admiral Hopper' },
    }

    // Act
    const created = await call(token, '/Users', 'POST', entra)
    const odd = await call(token, '/Users', 'POST', {
      ...entra,
      userName: 'a@acme.com',
      active: 'maybe',
    })
    const noEmail = await call(token, '/Users', 'POST', { ...entra, userName: 'not an email' })

    // Assert
    expect(created.status).toBe(201)
    expect(created.data).toMatchObject({
      userName: 'grace.hopper@acme.com',
      displayName: 'Rear Admiral Hopper',
      active: true,
    })
    expect([odd.status, noEmail.status]).toEqual([400, 400])
  })

  it('refuses the same person under a second userName, and a userName already taken', async () => {
    // Arrange
    const { call, setUp, oktaUser } = scimAuth()
    const { token } = await setUp()
    await call(token, '/Users', 'POST', oktaUser('ada.lovelace@acme.com'))
    const grace = await call(token, '/Users', 'POST', oktaUser('grace.hopper@acme.com'))

    // Act
    const alias = await call(
      token,
      '/Users',
      'POST',
      oktaUser('ada.lovelace@acme.com', { userName: 'ada@acme.com' }),
    )
    const clash = await call(token, `/Users/${String(grace.data.id)}`, 'PATCH', {
      schemas: [PATCH_URN],
      Operations: [{ op: 'replace', path: 'userName', value: 'ada.lovelace@acme.com' }],
    })

    // Assert
    expect(alias.status).toBe(409)
    expect(clash.status).toBe(409)
  })

  it("will not move a user onto someone else's email even when email changes are on", async () => {
    // Arrange
    const { call, setUp, oktaUser, person } = scimAuth({ allowEmailChange: true })
    const { token } = await setUp()
    await person('boss@acme.com')
    const ada = await call(token, '/Users', 'POST', oktaUser('ada.lovelace@acme.com'))

    // Act
    const moved = await call(token, `/Users/${String(ada.data.id)}`, 'PATCH', {
      schemas: [PATCH_URN],
      Operations: [
        { op: 'replace', path: 'emails[primary eq true].value', value: 'boss@acme.com' },
      ],
    })
    const away = await call(token, `/Users/${String(ada.data.id)}`, 'PATCH', {
      schemas: [PATCH_URN],
      Operations: [{ op: 'replace', path: 'emails', value: [{ value: 'ada@gmail.com' }] }],
    })

    // Assert
    expect(moved.status).toBe(409)
    expect(away.status).toBe(400)
  })
})
