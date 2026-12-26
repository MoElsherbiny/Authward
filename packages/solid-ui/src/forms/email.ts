import {
  type AuthUIValue,
  type EmailLinkFlow,
  magicLinkFlow,
  type UiMessageKey,
  verifyEmailFlow,
} from '@authward/ui-core'
import h from '@solidjs/h'
import { createMemo, type Element as SolidElement, untrack } from 'solid-js'
import { keyed, useAuthUI } from '../context'
import { Messages } from '../messages'
import { Button, backLink, Card, Field, Form, ResendButton } from '../primitives'
import { useFlowState } from '../use-flow'

/** Settings for {@link MagicLink} and {@link VerifyEmail}. */
export interface EmailProps {
  /** Fills in the email field, such as the address a sign-in just used. */
  readonly email?: string | null | undefined
  /** Shows a way back to the other ways to sign in. */
  readonly onBack?: ((event?: unknown) => void) | undefined
}

/** What the two email link screens share. */
function emailLinkScreen(
  heading: UiMessageKey,
  create: (ui: AuthUIValue, email: string | null | undefined) => EmailLinkFlow,
): (props: EmailProps) => SolidElement {
  const screen = (props: EmailProps): SolidElement => {
    const ui = useAuthUI()
    const flow = create(untrack(ui), props.email)
    const state = useFlowState(flow)
    const step = createMemo(() => state().step)
    const t = (key: string): string => ui().t(key)
    const busy = (): boolean => state().status === 'submitting'
    const submit = (_event: unknown): void => void flow.submit()
    const title = (): string => t(step() === 'sent' ? 'titles.checkEmail' : heading)
    return h(Card, { title, step }, () =>
      h(Form, { onSubmit: submit }, [
        h(Messages, { error: () => state().error, notice: () => state().notice }),
        h(Field, {
          label: () => t('labels.email'),
          type: 'email',
          name: 'email',
          autoComplete: 'email',
          inputMode: 'email',
          value: () => state().values.email,
          onChange: (value: string) => flow.setField('email', value),
          error: () => state().fieldErrors.email,
        }),
        () =>
          step() === 'sent'
            ? h(ResendButton, { resendIn: () => state().resendIn, busy, onSend: submit })
            : h(Button, { busy }, () => t('actions.sendLink')),
        backLink(ui, props),
      ]),
    ) as unknown as SolidElement
  }
  return keyed(screen, (props, ui) => [props.email, ui.callbackURL, ui.errorCallbackURL])
}

/** Sign in with a link sent by email. Needs the `magicLink` plugin. */
export const MagicLink: (props: EmailProps) => SolidElement = emailLinkScreen(
  'titles.magicLink',
  ({ client, callbackURL, errorCallbackURL }, email) =>
    magicLinkFlow(client, { callbackURL, errorCallbackURL, email }),
)

/** Sends the verification email again, such as after a sign-in said `EMAIL_NOT_VERIFIED`. */
export const VerifyEmail: (props: EmailProps) => SolidElement = emailLinkScreen(
  'actions.verifyEmail',
  ({ client, callbackURL }, email) => verifyEmailFlow(client, { callbackURL, email }),
)
