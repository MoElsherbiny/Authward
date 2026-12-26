import type { ClientError, ClientResult, FetchRequest } from '@authward/client'
import type { UiClient } from '../src/client'

type Reply = ClientResult<unknown> | (() => Promise<ClientResult<unknown>>)

export interface FakeClient extends UiClient {
  readonly requests: FetchRequest[]
  readonly sessionChanges: () => number
  readonly reply: (path: string, result: Reply) => void
}

export function ok<T>(data: T): ClientResult<T> {
  return { data, error: null }
}

export function fail(
  code: string,
  status = 400,
  extra: Partial<ClientError> = {},
): ClientResult<never> {
  return { data: null, error: { code, status, message: 'raw server text', ...extra } }
}

/** A client that answers from a queue per path and records every request. */
export function fakeClient(): FakeClient {
  const queues = new Map<string, Reply[]>()
  const requests: FetchRequest[] = []
  let changes = 0
  const $fetch = (async (request: FetchRequest) => {
    requests.push(request)
    const next = queues.get(request.path)?.shift()
    if (!next) return ok({})
    return typeof next === 'function' ? next() : next
  }) as UiClient['$fetch']
  return {
    $fetch,
    $session: {
      notifyChange: async () => {
        changes += 1
      },
    },
    requests,
    sessionChanges: () => changes,
    reply(path, result) {
      const queue = queues.get(path) ?? []
      queue.push(result)
      queues.set(path, queue)
    },
  }
}
