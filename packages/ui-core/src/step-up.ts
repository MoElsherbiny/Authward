import { type ClientResult, createStore, type Fetcher, type Store } from '@authward/client'
import type { UiClient } from './client'

/**
 * What the server wants before it goes on: `code` for a second factor, or `sign-in` when the
 * last sign-in is too long ago.
 */
export type StepUpNeed = 'code' | 'sign-in'

/** Asks people to confirm it's them, whichever screen the server asked it of. */
export interface StepUpGate {
  /** The client to give the screens. Calls the server puts on hold wait for the answer. */
  readonly client: UiClient
  /** What to ask for right now, or `null`. Show a prompt while it is set. */
  readonly need: Store<StepUpNeed | null>
  /** The person confirmed: the calls on hold are sent again. */
  readonly confirmed: () => void
  /** The person gave up: the calls on hold fail with the server's answer. */
  readonly cancel: () => void
}

const NEEDS: Readonly<Record<string, StepUpNeed>> = {
  STEP_UP_REQUIRED: 'code',
  SESSION_NOT_FRESH: 'sign-in',
}
const OWN_ROUTES = /^\/(two-factor|passkey)\/([a-z-]+\/)?(verify-)?step-up/

/** Creates a {@link StepUpGate} around a client. */
export function stepUpGate(client: UiClient): StepUpGate {
  const need = createStore<StepUpNeed | null>(null)
  let waiting: ((again: boolean) => void)[] = []
  const settle = (again: boolean): void => {
    const held = waiting
    waiting = []
    need.set(null)
    for (const release of held) release(again)
  }
  const confirm = async <T>(task: () => Promise<ClientResult<T>>): Promise<ClientResult<T>> => {
    const result = await task()
    const wanted = result.error ? NEEDS[result.error.code] : undefined
    if (!wanted) return result
    const again = await new Promise<boolean>((resolve) => {
      waiting.push(resolve)
      need.set(wanted)
    })
    return again ? task() : result
  }
  const $fetch: Fetcher = (request) => {
    const send = () => client.$fetch<never>(request)
    return OWN_ROUTES.test(request.path) ? send() : confirm(send)
  }
  return {
    client: { $fetch, $session: client.$session, $confirm: confirm },
    need,
    confirmed: () => settle(true),
    cancel: () => settle(false),
  }
}

const gates = new WeakMap<UiClient, StepUpGate>()

/** The one gate of a client, so a redraw never loses a call that is on hold. */
export function gateFor(client: UiClient): StepUpGate {
  const known = gates.get(client)
  if (known) return known
  const gate = stepUpGate(client)
  gates.set(client, gate)
  return gate
}
