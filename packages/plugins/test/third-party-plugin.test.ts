import { createAuthClient } from '@authward/client'
import { describe, expect, expectTypeOf, it } from 'vitest'
import { BASE, type Browser, pluginAuth, signedUp } from './fixtures/harness'
import { notes } from './fixtures/notes-plugin'

/** A `fetch` that sends the client's requests through a browser with cookies. */
function viaBrowser(browser: Browser): typeof fetch {
  return async (input, init) => {
    const url = new URL(String(input))
    const path = `${url.pathname.replace('/api/auth', '')}${url.search}`
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
    return browser.call(path, { body, post: init?.method === 'POST' })
  }
}

function setup() {
  const { auth } = pluginAuth([notes()])
  return { auth }
}

describe('a plugin written only from the guide', () => {
  it('adds its table to the schema the CLI and adapters read', () => {
    // Arrange
    const { auth } = setup()

    // Act
    const note = auth.schema.note

    // Assert
    expect(note?.fields.text?.type).toBe('string')
    expect(note?.fields.userId?.references?.model).toBe('user')
  })

  it('adds typed client methods that work end to end', async () => {
    // Arrange
    const { auth } = setup()
    const browser = await signedUp(auth)
    const client = createAuthClient<typeof auth>({
      baseURL: BASE,
      fetch: viaBrowser(browser),
      plugins: [{ id: 'notes', pathMethods: { '/notes/list': 'GET' } }],
    })

    // Act
    const added = await client.notes.add({ text: 'Buy milk' })
    const listed = await client.notes.list()

    // Assert
    expectTypeOf(listed.data).toEqualTypeOf<{ notes: { id: string; text: string }[] } | null>()
    expect(added.data?.id).toEqual(expect.any(String))
    expect(listed.data?.notes).toEqual([{ id: added.data?.id, text: 'Buy milk' }])
  })

  it('answers 401 to a request with no session', async () => {
    // Arrange
    const { auth } = setup()
    const client = createAuthClient<typeof auth>({
      baseURL: BASE,
      fetch: (input, init) => auth.handler(new Request(String(input), init)),
    })

    // Act
    const result = await client.notes.list()

    // Assert
    expect(result.data).toBeNull()
    expect(result.error?.status).toBe(401)
  })

  it('is callable from the server API by its endpoint key', async () => {
    // Arrange
    const { auth } = setup()
    const browser = await signedUp(auth)
    const headers = new Headers({ cookie: [...browser.cookies].map((c) => c.join('=')).join('; ') })

    // Act
    const result = await auth.api.listNotes({ headers })

    // Assert
    expect(result).toEqual({ notes: [] })
  })
})
