import { post, sessionChanged, type UiClient } from '../client'
import { baseOf, createEngine } from '../flow'
import { rememberSignOut } from '../one-tap'
import type { FlowBase } from '../types'

/** `signedIn` until sign-out works, then `signedOut`. */
export type AccountMenuStep = 'signedIn' | 'signedOut'

/** The account menu: who is signed in, and a sign-out that tells every tab. */
export interface AccountMenuFlow extends FlowBase<never, AccountMenuStep> {
  readonly signOut: () => Promise<boolean>
}

/** Creates the account menu flow. Signing out ends the session on the server first. */
export function accountMenuFlow(client: UiClient): AccountMenuFlow {
  const engine = createEngine<never, AccountMenuStep>('signedIn', {})
  const signOut = (): Promise<boolean> =>
    engine.run({}, async () => {
      const result = await post(client, '/sign-out', {})
      if (result.error) return { error: result.error }
      rememberSignOut(true)
      await sessionChanged(client)
      return { step: 'signedOut' }
    })
  return { ...baseOf(engine), signOut }
}

/** Up to two letters for an avatar, from the name or else the email. */
export function initials(name: string | null | undefined, email?: string | null): string {
  const words = (name ?? '').trim().split(/\s+/).filter(Boolean)
  const letters =
    words.length > 0
      ? words
          .slice(0, 2)
          .map((word) => Array.from(word)[0] ?? '')
          .join('')
      : (Array.from((email ?? '').trim())[0] ?? '')
  return letters.toLocaleUpperCase() || '?'
}
