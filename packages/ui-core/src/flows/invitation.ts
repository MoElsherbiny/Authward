import { post, sessionChanged, type UiClient } from '../client'
import { baseOf, createEngine } from '../flow'
import type { FlowBase } from '../types'

/**
 * `loading` until the invitation is read, then `ready`, `accepted` or `rejected`. `sign-in`
 * when nobody is signed in, `invalid` when it can't be used by this person, and `error` when
 * the server couldn't be asked, so `load` can be tried again.
 */
export type InvitationStep =
  'loading' | 'sign-in' | 'ready' | 'accepted' | 'rejected' | 'invalid' | 'error'

/** What the invited person sees before they answer. */
export interface InvitationDetailsData {
  readonly organizationName: string
  readonly role: string
  readonly inviterEmail: string | null
}

/** Shows an invitation and accepts or declines it. */
export interface AcceptInvitationFlow
  extends FlowBase<never, InvitationStep, InvitationDetailsData> {
  /** Reads the invitation. Runs once when a view mounts, and again to retry. */
  readonly load: () => Promise<boolean>
  readonly accept: () => Promise<boolean>
  readonly reject: () => Promise<boolean>
}

interface RawDetails {
  readonly organizationName: string
  readonly role: string
  readonly status: string
  readonly inviterEmail?: string | null
}

/** No answer, too many requests or a server failure: the invitation itself may be fine. */
export const canRetry = ({ status }: { readonly status: number }): boolean =>
  status === 0 || status === 429 || status >= 500

const ID = /^[\w-]{1,128}$/

/**
 * Creates the accept-invitation flow from the id in the invitation link. A malformed id
 * goes straight to `invalid` without a request. The server checks that the invitation is
 * for the signed-in user's email and still pending.
 */
export function acceptInvitationFlow(
  client: UiClient,
  options: { readonly invitationId: string | null | undefined },
): AcceptInvitationFlow {
  const invitationId = options.invitationId ?? ''
  const valid = ID.test(invitationId)
  const engine = createEngine<never, InvitationStep, InvitationDetailsData>(
    valid ? 'loading' : 'invalid',
    {},
  )
  const load = (): Promise<boolean> => {
    if (!valid) return Promise.resolve(false)
    return engine.run({}, async () => {
      const result = await client.$fetch<RawDetails>({
        path: '/organization/get-invitation',
        method: 'GET',
        query: { invitationId },
      })
      if (result.error?.status === 401) return { step: 'sign-in', status: 'idle' }
      if (result.error && canRetry(result.error)) {
        engine.goTo('error')
        return { error: result.error }
      }
      if (result.error || !result.data || result.data.status !== 'pending') {
        return { step: 'invalid', status: 'idle' }
      }
      const data = {
        organizationName: result.data.organizationName,
        role: result.data.role,
        inviterEmail: result.data.inviterEmail ?? null,
      }
      return { step: 'ready', status: 'idle', data }
    })
  }
  const answer = (path: string, step: 'accepted' | 'rejected'): Promise<boolean> =>
    engine.run({}, async () => {
      if (engine.get().step !== 'ready') return { status: 'idle' }
      const result = await post(client, path, { invitationId })
      if (result.error) return { error: result.error }
      if (step === 'accepted') await sessionChanged(client)
      return { step }
    })
  return {
    ...baseOf(engine),
    load,
    accept: () => answer('/organization/accept-invitation', 'accepted'),
    reject: () => answer('/organization/reject-invitation', 'rejected'),
  }
}
