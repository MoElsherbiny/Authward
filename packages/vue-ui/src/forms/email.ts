import {
  type AuthUIValue,
  type EmailLinkFlow,
  magicLinkFlow,
  type UiMessageKey,
  verifyEmailFlow,
} from '@authward/ui-core'
import { type DefineSetupFnComponent, h } from 'vue'
import { defineScreen, useAuthUI } from '../context'
import { Messages } from '../messages'
import { Button, Card, Field, Form, LinkButton, ResendButton } from '../primitives'
import { useFlowState } from '../use-flow'

/** Settings for {@link MagicLink} and {@link VerifyEmail}. */
export interface EmailProps {
  /** Fills in the email field, such as the address a sign-in just used. */
  readonly email?: string | null | undefined
  /** Shows a way back to the other ways to sign in. */
  readonly onBack?: (() => void) | undefined
}

/** What the two email link screens share. */
function emailLinkScreen(
  name: string,
  title: UiMessageKey,
  create: (ui: AuthUIValue, email: string | null | undefined) => EmailLinkFlow,
): DefineSetupFnComponent<EmailProps> {
  return defineScreen<EmailProps>(
    (props) => {
      const ui = useAuthUI()
      const flow = create(ui.value, props.email)
      const state = useFlowState(flow)
      return () => {
        const { t } = ui.value
        const current = state.value
        const sent = current.step === 'sent'
        const busy = current.status === 'submitting'
        const submit = (): void => void flow.submit()
        const heading = t(sent ? 'titles.checkEmail' : title)
        return h(Card, { title: heading, step: current.step }, () =>
          h(Form, { onSubmit: submit }, () => [
            h(Messages, { error: current.error, notice: current.notice }),
            h(Field, {
              label: t('labels.email'),
              type: 'email',
              name: 'email',
              autoComplete: 'email',
              inputMode: 'email',
              value: current.values.email,
              onChange: (value: string) => flow.setField('email', value),
              error: current.fieldErrors.email,
            }),
            sent
              ? h(ResendButton, { resendIn: current.resendIn, busy, onSend: submit })
              : h(Button, { busy }, () => t('actions.sendLink')),
            props.onBack
              ? h(LinkButton, {
                  label: t('actions.otherOptions'),
                  onClick: () => props.onBack?.(),
                })
              : null,
          ]),
        )
      }
    },
    {
      name,
      props: ['email', 'onBack'],
      settings: ({ email }, ui) => [email, ui.callbackURL, ui.errorCallbackURL],
    },
  )
}

/** Sign in with a link sent by email. Needs the `magicLink` plugin. */
export const MagicLink: DefineSetupFnComponent<EmailProps> = emailLinkScreen(
  'MagicLink',
  'titles.magicLink',
  ({ client, callbackURL, errorCallbackURL }, email) =>
    magicLinkFlow(client, { callbackURL, errorCallbackURL, email }),
)

/** Sends the verification email again, such as after a sign-in said `EMAIL_NOT_VERIFIED`. */
export const VerifyEmail: DefineSetupFnComponent<EmailProps> = emailLinkScreen(
  'VerifyEmail',
  'actions.verifyEmail',
  ({ client, callbackURL }, email) => verifyEmailFlow(client, { callbackURL, email }),
)
