import { describe, expect, it } from 'vitest'
import type { UsernameOptions } from '../src/index'
import { usernameAuth } from './fixtures/username'

describe('changing a username', () => {
  async function changing(options: UsernameOptions = {}) {
    const app = usernameAuth(options)
    const ada = app.browser()
    await app.signUp('ada', {}, ada)
    const change = (name: string, body = {}) =>
      ada.json('/username/change', { body: { username: name, ...body } })
    return { ...app, ada, change }
  }

  it('moves sign-in to the new name and keeps the old one from others', async () => {
    // Arrange
    const { change, signIn, signUp, available, events } = await changing()

    // Act
    const changed = await change('Countess')
    const statuses = [(await signIn('countess')).status, (await signIn('ada')).status]
    const stolen = await signUp('ada', { email: 'thief@b.co' })
    const back = await change('ada')

    // Assert
    expect(changed.data).toEqual({ username: 'countess', displayUsername: 'Countess' })
    expect(statuses).toEqual([200, 401])
    expect(stolen.data).toMatchObject({ code: 'USERNAME_TAKEN' })
    expect(back.status).toBe(200)
    expect((await available('countess')).data.available).toBe(false)
    expect(events.find((e) => e.type === 'username.changed')?.detail).toEqual({
      from: 'ada',
      to: 'countess',
    })
  })

  it('allows a new spelling of the same name, and frees names at once with 0 days', async () => {
    // Arrange
    const { change, available } = await changing({ releaseAfterDays: 0 })

    // Act
    const respelled = await change('ADA')
    await change('countess')

    // Assert
    expect(respelled.data).toEqual({ username: 'ada', displayUsername: 'ADA' })
    expect((await available('ada')).data.available).toBe(true)
  })

  it('needs a session, and the right password when one is given', async () => {
    // Arrange
    const { change, browser } = await changing()

    // Act
    const wrong = await change('countess', { password: 'not the password' })
    const signedOut = await browser().json('/username/change', { body: { username: 'x-y-z' } })

    // Assert
    expect(wrong.data).toMatchObject({ code: 'INVALID_PASSWORD' })
    expect(signedOut.status).toBe(401)
  })
})
