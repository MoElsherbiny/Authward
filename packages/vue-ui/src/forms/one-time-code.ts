import {
  type AuthUIValue,
  emailOtpFlow,
  type OneTimeCodeFlow,
  type OneTimeCodeWording,
  oneTimeCodeWording,
  phoneOtpFlow,
} from '@authward/ui-core'
import { type DefineSetupFnComponent, h, type VNodeChild } from 'vue'
import { defineScreen, useAuthUI } from '../context'
import { Messages } from '../messages'
import { Button, Card, Field, Form, LinkButton, ResendButton } from '../primitives'
import { useDone, useFlowState } from '../use-flow'
import { TwoFactor } from './two-factor'

/** Settings for {@link PhoneOtp}. */
export interface PhoneOtpProps {
  /** Runs once the user is signed in, such as to navigate away. */
  readonly onSignedIn?: (() => void) | undefined
  /** Shows a way back to the other ways to sign in. */
  readonly onBack?: (() => void) | undefined
}

/** Settings for {@link EmailOtp}. */
export interface EmailOtpProps extends PhoneOtpProps {
  /** Fills in the email field. */
  readonly email?: string | null | undefined
}

type State = ReturnType<OneTimeCodeFlow['get']>

function codeForm(
  ui: AuthUIValue,
  flow: OneTimeCodeFlow,
  state: State,
  words: OneTimeCodeWording,
): VNodeChild {
  const { t } = ui
  const busy = state.status === 'submitting'
  const card = { title: t(words.title), subtitle: t(words.hint), step: 'code' }
  return h(Card, card, () =>
    h(Form, { onSubmit: () => void flow.verify() }, () => [
      h(Messages, { error: state.error, notice: state.notice }),
      h(Field, {
        key: 'code',
        label: t('labels.code'),
        value: state.values.code,
        onChange: (value: string) => flow.setField('code', value),
        error: state.fieldErrors.code,
        autoComplete: 'one-time-code',
        inputMode: 'numeric',
        maxLength: 40,
        code: true,
        autoFocus: true,
      }),
      h(Button, { busy }, () => t('actions.verify')),
      h(ResendButton, {
        resendIn: state.resendIn,
        busy,
        onSend: () => void flow.sendCode(),
      }),
      h(LinkButton, { label: t(words.change), onClick: flow.changeAddress }),
    ]),
  )
}

function addressForm(
  ui: AuthUIValue,
  flow: OneTimeCodeFlow,
  state: State,
  words: OneTimeCodeWording,
  onBack: (() => void) | undefined,
): VNodeChild {
  const { t } = ui
  return h(Card, { title: t(words.title), step: 'address' }, () =>
    h(Form, { onSubmit: () => void flow.sendCode() }, () => [
      h(Messages, { error: state.error, notice: null }),
      h(Field, {
        key: 'address',
        label: t(words.label),
        type: words.type,
        name: words.name,
        autoComplete: words.type,
        inputMode: words.type,
        value: state.values.address,
        onChange: (value: string) => flow.setField('address', value),
        error: state.fieldErrors.address,
      }),
      h(Button, { busy: state.status === 'submitting' }, () => t('actions.sendCode')),
      onBack ? h(LinkButton, { label: t('actions.otherOptions'), onClick: onBack }) : null,
    ]),
  )
}

/** What the two one-time code screens share. */
function oneTimeCodeScreen(
  name: string,
  kind: 'email' | 'phone',
): DefineSetupFnComponent<EmailOtpProps> {
  return defineScreen<EmailOtpProps>(
    (props) => {
      const ui = useAuthUI()
      const { client } = ui.value
      const start = kind === 'phone' ? phoneOtpFlow : emailOtpFlow
      const flow = start(client, { address: props.email })
      const words = oneTimeCodeWording[kind]
      const state = useFlowState(flow)
      const signedIn = (): void => props.onSignedIn?.()
      useDone(state, signedIn)
      return () => {
        const current = state.value
        const { step, data } = current
        if (step === 'done') return h(Card, { title: ui.value.t('titles.done'), step })
        if (step === 'two-factor' && data) {
          const onCancel = flow.changeAddress
          return h(TwoFactor, { challenge: data, onSignedIn: signedIn, onCancel })
        }
        return step === 'code'
          ? codeForm(ui.value, flow, current, words)
          : addressForm(ui.value, flow, current, words, props.onBack)
      }
    },
    {
      name,
      props: ['email', 'onSignedIn', 'onBack'],
      settings: ({ email }) => [email],
    },
  )
}

/** Sign in with a one-time code sent by email. Needs the `emailOTP` plugin. */
export const EmailOtp: DefineSetupFnComponent<EmailOtpProps> = oneTimeCodeScreen(
  'EmailOtp',
  'email',
)

/** Sign in with a one-time code sent by text message. Needs the `phoneNumber` plugin. */
export const PhoneOtp: DefineSetupFnComponent<PhoneOtpProps> = oneTimeCodeScreen(
  'PhoneOtp',
  'phone',
)
