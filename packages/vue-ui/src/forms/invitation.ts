import {
  type AcceptInvitationFlow,
  type AuthUIValue,
  acceptInvitationFlow,
} from '@authward/ui-core'
import { type DefineSetupFnComponent, h, onMounted, type VNodeChild } from 'vue'
import { defineScreen, useAuthUI } from '../context'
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
  /** Runs after the invitation is accepted. */
  readonly onAccepted?: (() => void) | undefined
}

/** Every step before the invitation can be shown. */
function earlyStep(
  ui: AuthUIValue,
  current: ReturnType<AcceptInvitationFlow['get']>,
  load: () => void,
): VNodeChild {
  const { t, links } = ui
  if (current.step === 'sign-in')
    return signInFirst(ui, t('titles.invitation'), t('hints.invitationSignIn'))
  if (current.step === 'invalid') {
    const card = {
      title: t('titles.invitationInvalid'),
      subtitle: t('hints.invitationInvalid'),
    }
    return h(Card, { ...card, step: 'invalid' }, () =>
      h(NavLink, { href: links.reauthenticate, label: t('actions.otherAccount') }),
    )
  }
  if (current.step === 'error') return retryCard(ui, current.error, load)
  return current.data ? null : loadingCard(ui, t('titles.invitation'))
}

/**
 * Shows who invited the user and to which organization, then accepts or declines. The
 * server only accepts an invitation that is pending and was sent to the signed-in email.
 * Someone who isn't signed in gets links to sign in or up first.
 */
export const AcceptInvitation: DefineSetupFnComponent<AcceptInvitationProps> =
  defineScreen<AcceptInvitationProps>(
    (props) => {
      const ui = useAuthUI()
      const flow = acceptInvitationFlow(ui.value.client, { invitationId: props.invitationId })
      const state = useFlowState(flow)
      const load = (): void => void flow.load()
      onMounted(load)
      return () => {
        const { t, links } = ui.value
        const current = state.value
        const data = current.data
        const early = earlyStep(ui.value, current, load)
        if (early || !data) return early
        if (current.step === 'accepted' || current.step === 'rejected') {
          const accepted = current.step === 'accepted'
          const title = accepted
            ? t('titles.invitationAccepted', { organization: data.organizationName })
            : t('titles.invitationDeclined')
          return h(Card, { title, step: current.step }, () =>
            accepted ? h(NavLink, { href: props.continueURL, label: t('actions.continue') }) : null,
          )
        }
        const values = {
          organization: data.organizationName,
          role: roleLabel(t, data.role),
          inviter: data.inviterEmail ?? '',
        }
        const busy = current.status === 'submitting'
        const accept = (): void => {
          void flow.accept().then((done) => done && props.onAccepted?.())
        }
        return h(
          Card,
          {
            title: t('titles.invitation'),
            subtitle: t(
              data.inviterEmail ? 'hints.invitation' : 'hints.invitationNoInviter',
              values,
            ),
            step: 'ready',
          },
          () =>
            h('div', { class: ui.value.cx('form') }, [
              h(Messages, { error: current.error, notice: null }),
              current.error?.code === 'EMAIL_NOT_VERIFIED'
                ? h(NavLink, { href: links.verifyEmail, label: t('actions.resendVerification') })
                : null,
              h('span', { class: 'ag-row' }, [
                h(Button, { type: 'button', busy, onClick: accept }, () => t('actions.accept')),
                h(
                  Button,
                  {
                    type: 'button',
                    variant: 'secondary',
                    disabled: busy,
                    onClick: () => void flow.reject(),
                  },
                  () => t('actions.decline'),
                ),
              ]),
            ]),
        )
      }
    },
    {
      name: 'AcceptInvitation',
      props: ['invitationId', 'continueURL', 'onAccepted'],
      settings: ({ invitationId }) => [invitationId],
    },
  )
