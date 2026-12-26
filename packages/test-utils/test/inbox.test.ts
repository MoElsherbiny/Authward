import { describe, expect, it } from 'vitest'
import { createInbox } from '../src/app'

describe('createInbox', () => {
  it.each([
    ['email', { email: 'a@example.com' }, 'a@example.com'],
    ['to', { to: 'b@example.com' }, 'b@example.com'],
    ['phone number', { phoneNumber: '+201001234567' }, '+201001234567'],
    ['user', { user: { email: 'c@example.com' } }, 'c@example.com'],
    ['nothing', { user: { email: 7 } }, ''],
  ])('reads the address from %s', async (_name, data, to) => {
    // Arrange
    const inbox = createInbox()

    // Act
    await inbox.capture('message')(data)

    // Assert
    expect(inbox.last('message')).toEqual({
      kind: 'message',
      to,
      url: undefined,
      code: undefined,
      data,
    })
  })

  it.each([
    ['otp', { otp: '1', code: '2', token: '3' }, '1'],
    ['code', { code: '2', token: '3' }, '2'],
    ['token', { token: '3', url: 'https://app.test/x' }, '3'],
  ])('reads the code from %s first', async (_name, data, code) => {
    // Arrange
    const inbox = createInbox()

    // Act
    await inbox.capture('message')(data)

    // Assert
    expect(inbox.last('message').code).toBe(code)
  })

  it('finds the newest message of a kind, for everyone or one address', async () => {
    // Arrange
    const inbox = createInbox()
    const send = inbox.capture('code')
    await send({ email: 'ada@example.com', otp: '1' })
    await send({ email: 'ada@example.com', otp: '2' })
    await send({ email: 'bo@example.com', otp: '3' })

    // Act
    const newest = inbox.last('code')
    const hers = inbox.last('code', 'ada@example.com')

    // Assert
    expect([newest.code, hers.code]).toEqual(['3', '2'])
    expect(inbox.all('ada@example.com').map(({ code }) => code)).toEqual(['1', '2'])
  })

  it('says which messages are there when the one asked for is not', async () => {
    // Arrange
    const inbox = createInbox()
    await inbox.capture('welcome')({ email: 'ada@example.com' })

    // Act and Assert
    expect(() => inbox.last('reset', 'bo@example.com')).toThrow(
      'No "reset" message to bo@example.com. The inbox has: welcome to ada@example.com.',
    )
    expect(() => inbox.last('reset')).toThrow('No "reset" message. The inbox has: welcome')
  })

  it('hands out copies of its list, and forgets everything on clear', async () => {
    // Arrange
    const inbox = createInbox()
    await inbox.capture('welcome')({ email: 'ada@example.com' })
    const before = inbox.all()

    // Act
    inbox.clear()

    // Assert
    expect(before).toHaveLength(1)
    expect(inbox.all()).toEqual([])
    expect(() => inbox.last('welcome')).toThrow('The inbox has: nothing.')
  })
})
