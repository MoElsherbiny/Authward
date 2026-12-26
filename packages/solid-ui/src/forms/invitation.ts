import { type AuthUIValue, acceptInvitationFlow } from '@authward/ui-core'
import h from '@solidjs/h'
import { createMemo, onSettled, type Element as SolidElement, untrack } from 'solid-js'
import { keyed, switching, useAuthUI } from '../context'
import { Messages, NavLink } from '../messages'
import { roleLabel } from '../org-parts'
import { Button, Card } from '../primitives'
import { loadingCard, retryCard, signInFirst } from '../request-parts'
import { useFlowState } from '../use-flow'

/** Settings for {@link AcceptInvitation}. */
export interface AcceptInvitationProps {
  /** The id from the invitation link. A malformed id shows "doesn't work" with no request. */
  readonly invitationId: string | null | undefined
  /** Where "Continue" goes after joining. Only same-site paths and https links are kept. */
  readonly continueURL?: string | undefined
  /** Runs after the invitation is accepted. Through `h`, give it an argument. */
  readonly onAccepted?: ((event?: unknown) => void) | undefined
}

function AcceptInvitationScreen(props: AcceptInvitationProps): SolidElement {
  const ui = useAuthUI()
  const flow = acceptInvitationFlow(untrack(ui).client, { invitationId: props.invitationId })
  const state = useFlowState(flow)
  const load = (): void => void flow.load()
  onSettled(load)
  const t: AuthUIValue['t'] = (key, values) => ui().t(key, values)
  const step = createMemo(() => state().step)
  const values = (): Record<string, string> => {
    const data = state().data
    return {
      organization: data?.organizationName ?? '',
      role: data ? roleLabel(t, data.role) : '',
      inviter: data?.inviterEmail ?? '',
    }
  }
  const title = (): string => {
    const now = step()
    if (now === 'invalid') return t('titles.invitationInvalid')
    if (now === 'accepted') return t('titles.invitationAccepted', values())
    if (now === 'rejected') return t('titles.invitationDeclined')
    return t('titles.invitation')
  }
  const subtitle = (): string | undefined => {
    const now = step()
    if (now === 'invalid') return t('hints.invitationInvalid')
    if (now !== 'ready') return undefined
    return t(
      state().data?.inviterEmail ? 'hints.invitation' : 'hints.invitationNoInviter',
      values(),
    )
  }
  const accept = (): void => {
    void flow.accept().then((done) => done && props.onAccepted?.(undefined))
  }
  const busy = (): boolean => state().status === 'submitting'
  const actions = (): unknown =>
    h('div', { class: () => ui().cx('form') }, [
      h(Messages, { error: () => state().error, notice: null }),
      () =>
        state().error?.code === 'EMAIL_NOT_VERIFIED'
          ? h(NavLink, {
              href: () => ui().links.verifyEmail,
              label: () => t('actions.resendVerification'),
            })
          : null,
      h('span', { class: 'ag-row' }, [
        h(Button, { type: 'button', busy, onClick: (_event: unknown) => accept() }, () =>
          t('actions.accept'),
        ),
        h(
          Button,
          {
            type: 'button',
            variant: 'secondary',
            disabled: busy,
            onClick: (_event: unknown) => void flow.reject(),
          },
          () => t('actions.decline'),
        ),
      ]),
    ])
  const card = (): unknown =>
    h(Card, { title, subtitle, step }, () => {
      const now = step()
      if (now === 'accepted')
        return h(NavLink, { href: () => props.continueURL, label: () => t('actions.continue') })
      if (now === 'ready') return actions()
      if (now !== 'invalid') return null
      const href = (): string | undefined => ui().links.reauthenticate
      return h(NavLink, { href, label: () => t('actions.otherAccount') })
    })
  const special = createMemo(() => {
    const now = step()
    return now === 'loading' || now === 'sign-in' || now === 'error' ? now : null
  })
  return switching(() => {
    const now = special()
    if (now === 'loading') return loadingCard(ui, title)
    if (now === 'sign-in') return signInFirst(ui, title, () => t('hints.invitationSignIn'))
    return now === 'error' ? retryCard(ui, () => state().error, load) : card()
  })
}

/**
 * Shows who invited the user and to which organization, then accepts or declines. The
 * server only accepts an invitation that is pending and was sent to the signed-in email.
 * Someone who isn't signed in gets links to sign in or up first.
 */
export const AcceptInvitation: (props: AcceptInvitationProps) => SolidElement = keyed(
  AcceptInvitationScreen,
  (props) => [props.invitationId],
)
