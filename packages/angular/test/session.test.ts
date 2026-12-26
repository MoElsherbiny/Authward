import { REQUEST } from '@angular/core'
import { TestBed } from '@angular/core/testing'
import { createAuthClient } from '@authward/client'
import { type Adapter, createAuth } from '@authward/core'
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest'
import { injectAuthClient, injectSession, provideAuthward, sessionReady } from '../src'
import { fakeClient, pageRequest, USER } from './fake'

afterEach(() => TestBed.resetTestingModule())

describe('injectSession', () => {
  it('gives a signal that fills in when the session loads', async () => {
    // Arrange
    TestBed.configureTestingModule({
      providers: [provideAuthward({ client: fakeClient('signed-in') })],
    })
    // Act
    const session = TestBed.runInInjectionContext(() => injectSession())
    const before = session().isPending
    await vi.waitFor(() => expect(session().isPending).toBe(false))
    // Assert
    expect(before).toBe(true)
    expect(session().data).toMatchObject({ user: USER })
  })
})

describe('sessionReady', () => {
  it('waits for the check that follows a sign-in', async () => {
    const answers = [null, { user: USER, session: { id: 's1' } }]
    const { $session } = createAuthClient({
      baseURL: 'https://app.example',
      fetch: async () => Response.json(answers.shift() ?? null),
      refetchOnFocus: false,
    })
    await $session.refetch()
    void $session.notifyChange()

    const state = await sessionReady($session)

    expect(state.data).toMatchObject({ user: USER })
  })

  it('settles when the response breaks off', async () => {
    const { $session } = createAuthClient({
      baseURL: 'https://app.example',
      fetch: async () =>
        new Response(
          new ReadableStream({ start: (stream) => stream.error(new TypeError('terminated')) }),
        ),
      refetchOnFocus: false,
    })
    const state = await sessionReady($session)
    expect(state).toMatchObject({ data: null, isPending: false, error: { code: 'NETWORK_ERROR' } })
  })
})

describe('client factory for server rendering', () => {
  it('gets the page request cookie and is stopped with the app', () => {
    // Arrange
    const made: string[] = []
    const dispose = vi.fn()
    TestBed.configureTestingModule({
      providers: [
        { provide: REQUEST, useValue: pageRequest('ag.session=abc') },
        provideAuthward({
          createClient: ({ cookie }) => {
            made.push(cookie ?? 'none')
            const client = fakeClient('signed-in')
            client.$session.dispose = dispose
            return client
          },
        }),
      ],
    })
    // Act
    TestBed.runInInjectionContext(() => injectAuthClient())
    TestBed.resetTestingModule()
    // Assert
    expect(made).toEqual(['ag.session=abc'])
    expect(dispose).toHaveBeenCalledOnce()
  })

  it('gets no cookie in the browser', () => {
    // Arrange
    const made: (string | null)[] = []
    TestBed.configureTestingModule({
      providers: [
        provideAuthward({
          createClient: ({ cookie }) => {
            made.push(cookie)
            return fakeClient('signed-out')
          },
        }),
      ],
    })
    // Act
    TestBed.runInInjectionContext(() => injectAuthClient())
    // Assert
    expect(made).toEqual([null])
  })
})

describe('types', () => {
  it('gives the signal the extra fields of the server', () => {
    const makeAuth = () =>
      createAuth({
        database: {} as Adapter,
        user: { additionalFields: { company: { type: 'string' } } },
      })
    type Session = ReturnType<ReturnType<typeof injectSession<ReturnType<typeof makeAuth>>>>
    type User = NonNullable<Session['data']>['user']
    expectTypeOf<User['company']>().toEqualTypeOf<string>()
    expectTypeOf<User>().not.toHaveProperty('compnay')
  })
})
