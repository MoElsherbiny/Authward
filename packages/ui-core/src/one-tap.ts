import type { ClientResult } from '@authward/client'
import type { OneTapClient, OneTapOptions } from '@authward/client/one-tap'
import { afterSignIn, type TwoFactorData } from './after-sign-in'
import { post, type UiClient } from './client'
import type { Engine } from './flow'

/** Turns on Google One Tap: the browser's Google client id, and how the prompt behaves. */
export type OneTapSettings = Omit<OneTapOptions, 'signal'>

/** A sign-in on the same screen, such as the password form. The prompt closes when it is over. */
export interface OneTapNeighbor {
  readonly subscribe: (listener: (state: { readonly step: string }) => void) => () => void
}

const SIGNED_OUT = 'authward.signed-out'

/**
 * Remembers in this browser that someone signed out here, or signed in again. Google's own switch
 * works only while its script is loaded, which it rarely is on the page with the sign-out button.
 */
export function rememberSignOut(signedOut: boolean): void {
  try {
    if (signedOut) localStorage.setItem(SIGNED_OUT, '1')
    else localStorage.removeItem(SIGNED_OUT)
  } catch {
    // No storage here, such as on a phone or with cookies blocked.
  }
}

function signedOutHere(): boolean {
  try {
    return localStorage.getItem(SIGNED_OUT) !== null
  } catch {
    return false
  }
}

const OVER = new Set(['two-factor', 'done'])

/** Shows the prompt and runs its answer through `engine`. Returns a function that closes it. */
export function startOneTap(
  client: UiClient,
  engine: Engine<'pending', 'options' | 'two-factor' | 'done', TwoFactorData>,
  settings: OneTapSettings | undefined,
  beside: OneTapNeighbor | undefined,
): () => void {
  if (!settings || typeof document === 'undefined') return () => {}
  const closing = new AbortController()
  const { signal } = closing
  const closeWhenOver = ({ step }: { readonly step: string }): void => {
    if (OVER.has(step)) closing.abort()
  }
  const unsubscribe = [engine.subscribe(closeWhenOver), beside?.subscribe(closeWhenOver)]

  const social: OneTapClient['signIn']['social'] = async (input) => {
    let result: ClientResult<unknown> = { data: null, error: null }
    // Someone who is already signing in another way, or left, isn't signed in twice.
    if (signal.aborted || engine.get().status === 'submitting') return result
    engine.setField('pending', input.provider)
    await engine.run({ clearOnError: ['pending'] }, async () => {
      result = await post(client, '/sign-in/social', input)
      if (!result.error) rememberSignOut(false)
      return afterSignIn(client, result, ['pending'])
    })
    return result
  }
  // Nobody who just signed out is signed straight back in. They still see the prompt.
  const autoSelect = settings.autoSelect === true && !signedOutHere()
  // Loaded only when it is on. If Google's script is blocked, the normal button is still there.
  void import('@authward/client/one-tap')
    .then(({ googleOneTap }) =>
      googleOneTap({ signIn: { social } }, { ...settings, autoSelect, signal }),
    )
    .catch(() => {})

  return () => {
    for (const stop of unsubscribe) stop?.()
    closing.abort()
  }
}
