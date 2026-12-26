import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest'
import { createAuthClient } from '../src/create-client'
import { disableOneTapAutoSelect, googleOneTap, type OneTapClient } from '../src/one-tap'
import type { TestAuth } from './server'

interface Config {
  nonce: string
  callback: (answer: { credential: string }) => void
}
type Moment = 'skipped' | 'dismissed' | 'credential_returned'

/** Google's script, as the page sees it once loaded. */
function fakeGoogle() {
  let config: Config | undefined
  let listener: ((moment: unknown) => void) | undefined
  const id = {
    initialize: vi.fn((given: Config) => {
      config = given
    }),
    prompt: vi.fn((given: (moment: unknown) => void) => {
      listener = given
    }),
    cancel: vi.fn(),
    disableAutoSelect: vi.fn(),
  }
  vi.stubGlobal('google', { accounts: { id } })
  const moment = (kind: Moment) =>
    listener?.({
      isSkippedMoment: () => kind === 'skipped',
      isDismissedMoment: () => kind !== 'skipped',
      getDismissedReason: () => (kind === 'dismissed' ? 'cancel_called' : kind),
    })
  return {
    id,
    moment,
    answer: () => config?.callback({ credential: 'id-token' }),
    config: () => config,
  }
}

function fakeClient(error: { code: string; message: string; status: number } | null = null) {
  const social = vi.fn(async () => ({ data: error ? null : { user: { id: 'u' } }, error }))
  return { client: { signIn: { social } }, social }
}

/** Lets `googleOneTap` get past loading the script. */
const shown = () => new Promise((resolve) => setTimeout(resolve))

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('googleOneTap', () => {
  it('signs in with the ID token and the nonce it asked Google to put in it', async () => {
    // Arrange
    const google = fakeGoogle()
    const { client, social } = fakeClient()
    const result = googleOneTap(client, { clientId: 'c' })
    await shown()

    // Act
    google.answer()
    google.moment('credential_returned')

    // Assert
    expect(await result).toEqual({ status: 'done', data: { user: { id: 'u' } } })
    const nonce = google.config()?.nonce
    expect(nonce).toMatch(/^[0-9a-f]{64}$/)
    expect(social).toHaveBeenCalledWith({
      provider: 'google',
      idToken: { token: 'id-token', nonce },
    })
  })

  it.each(['skipped', 'dismissed'] as const)('says when the prompt was %s', async (kind) => {
    // Arrange
    const google = fakeGoogle()
    const { client, social } = fakeClient()
    const result = googleOneTap(client, { clientId: 'c' })
    await shown()

    // Act
    google.moment(kind)

    // Assert
    expect(await result).toEqual({ status: kind })
    expect(social).not.toHaveBeenCalled()
  })

  it('hands back the error of the server', async () => {
    // Arrange
    const google = fakeGoogle()
    const error = { code: 'ACCOUNT_NOT_LINKED', message: 'no', status: 409 }
    const result = googleOneTap(fakeClient(error).client, { clientId: 'c' })
    await shown()

    // Act
    google.answer()

    // Assert
    expect(await result).toEqual({ status: 'failed', error })
  })

  it('closes the prompt when aborted', async () => {
    // Arrange
    const google = fakeGoogle()
    const leaving = new AbortController()
    const result = googleOneTap(fakeClient().client, { clientId: 'c', signal: leaving.signal })
    await shown()

    // Act
    leaving.abort()

    // Assert
    expect(await result).toEqual({ status: 'dismissed' })
    expect(google.id.cancel).toHaveBeenCalled()
  })

  it('loads the script once with the CSP nonce, and can try again after a failure', async () => {
    // Arrange
    const scripts: Record<string, unknown>[] = []
    vi.stubGlobal('document', {
      createElement: () => ({ remove: () => {} }),
      head: { append: (script: Record<string, unknown>) => void scripts.push(script) },
    })
    const start = () => googleOneTap(fakeClient().client, { clientId: 'c', scriptNonce: 'csp' })

    // Act
    const both = [start(), start()].map((attempt) => attempt.catch((e: Error) => e.message))
    await shown()
    const first = scripts.length
    const fail = scripts[0]?.onerror as (() => void) | undefined
    fail?.()
    const messages = await Promise.all(both)
    void start().catch(() => {})
    await shown()

    // Assert
    expect(first).toBe(1)
    expect(scripts[0]).toMatchObject({
      src: 'https://accounts.google.com/gsi/client',
      nonce: 'csp',
    })
    expect(messages[0]).toContain('did not load')
    expect(scripts).toHaveLength(2)
  })

  it('turns automatic sign-in off after a sign-out', () => {
    // Arrange
    const google = fakeGoogle()

    // Act
    disableOneTapAutoSelect()

    // Assert
    expect(google.id.disableAutoSelect).toHaveBeenCalled()
  })
})

it('takes a typed client as it is', () => {
  // Arrange
  const client = createAuthClient<TestAuth>()

  // Assert
  expectTypeOf(client).toExtend<OneTapClient>()
})
