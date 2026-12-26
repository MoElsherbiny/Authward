import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AuthPlugin } from '../src/index'
import { emailAuth, PASSWORD, request, signUp } from './fixtures/email-auth'

const DAY = 86_400_000
const text = { type: 'string' } as const

/** Tables that name people without a foreign key. */
const notes: AuthPlugin = {
  id: 'notes',
  schema: {
    note: {
      modelName: 'note',
      fields: {
        subject: { ...text, personal: { holds: 'user-id', when: { kind: 'user' } } },
        kind: text,
        author: { ...text, required: false, personal: { holds: 'user-id', onErase: 'clear' } },
        editor: { ...text, personal: { holds: 'user-id', onErase: 'clear' } },
        log: { ...text, personal: { holds: 'user-id', onErase: 'keep' } },
        email: { ...text, personal: { holds: 'email' } },
      },
    },
  },
}

const row = (id: string, values: Record<string, unknown> = {}) => ({
  id,
  subject: 'x',
  kind: 'user',
  author: 'x',
  editor: 'x',
  log: 'x',
  email: 'x@example.com',
  ...values,
})

async function deleteAda(emailVerified: boolean) {
  const { auth, adapter } = emailAuth({ plugins: [notes], user: { deleteUser: { enabled: true } } })
  const { cookie } = await signUp(auth)
  const { store } = await auth.$context
  const user = await store.findOne<{ id: string; email: string }>('user', [])
  const id = user?.id ?? ''
  await store.updateMany('user', [], { emailVerified })
  await store.create('note', row('about', { subject: id }))
  await store.create('note', row('other-kind', { subject: id, kind: 'team' }))
  await store.create('note', row('written', { author: id, editor: id, log: id }))
  await store.create('note', row('addressed', { email: user?.email }))
  const response = await auth.handler(
    request('/delete-user', { body: { password: PASSWORD }, cookie }),
  )
  expect(response.status).toBe(200)
  return { id, notes: adapter.tables.note ?? [] }
}

describe('fields marked as personal', () => {
  afterEach(() => vi.useRealTimers())

  it('deletes, clears or keeps rows as the mark says', async () => {
    // Act
    const { id, notes: left } = await deleteAda(true)

    // Assert
    expect(left.map((note) => note.id).sort()).toEqual(['other-kind', 'written'])
    expect(left.find((note) => note.id === 'written')).toMatchObject({
      author: null,
      editor: 'erased-user',
      log: id,
    })
  })

  it('does not touch rows by an email address the user never proved', async () => {
    // Act
    const { notes: left } = await deleteAda(false)

    // Assert
    expect(left.map((note) => note.id)).toContain('addressed')
  })

  it('tells plugins when a session in use is extended, and survives their errors', async () => {
    // Arrange
    vi.useFakeTimers({ toFake: ['Date'] })
    const seen: string[] = []
    const { auth } = emailAuth({
      plugins: [
        {
          id: 'broken',
          onSessionExtended: () => {
            throw new Error('down')
          },
        },
        { id: 'watcher', onSessionExtended: (session) => void seen.push(session.userId) },
      ],
    })
    const { cookie } = await signUp(auth)
    await auth.handler(request('/get-session', { cookie }))
    const early = seen.length
    vi.setSystemTime(Date.now() + 2 * DAY)

    // Act
    const response = await auth.handler(request('/get-session', { cookie }))

    // Assert
    expect(response.status).toBe(200)
    expect(early).toBe(0)
    expect(seen).toHaveLength(1)
  })
})
