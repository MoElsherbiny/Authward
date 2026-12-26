import {
  type AuthUIValue,
  emailOtpFlow,
  type OneTimeCodeFlow,
  type OneTimeCodeWording,
  oneTimeCodeWording,
  phoneOtpFlow,
} from '@authward/ui-core'
import h from '@solidjs/h'
import { type Accessor, createMemo, type Element as SolidElement, untrack } from 'solid-js'
import { keyed, switching, useAuthUI } from '../context'
import { Messages } from '../messages'
import { Button, backLink, Card, Field, Form, LinkButton, ResendButton } from '../primitives'
import { useDone, useFlowState } from '../use-flow'
import { TwoFactor } from './two-factor'

/** Settings for {@link PhoneOtp}. */
export interface PhoneOtpProps {
  /** Runs once the user is signed in, such as to navigate away. */
  readonly onSignedIn?: ((event?: unknown) => void) | undefined
  /** Shows a way back to the other ways to sign in. */
  readonly onBack?: ((event?: unknown) => void) | undefined
}

/** Settings for {@link EmailOtp}. */
export interface EmailOtpProps extends PhoneOtpProps {
  /** Fills in the email field. */
  readonly email?: string | null | undefined
}

type State = Accessor<ReturnType<OneTimeCodeFlow['get']>>

function codeForm(
  ui: Accessor<AuthUIValue>,
  flow: OneTimeCodeFlow,
  state: State,
  words: OneTimeCodeWording,
): unknown {
  const t = (key: string): string => ui().t(key)
  const busy = (): boolean => state().status === 'submitting'
  return h(Form, { onSubmit: (_event: unknown) => void flow.verify() }, [
    h(Messages, { error: () => state().error, notice: () => state().notice }),
    h(Field, {
      label: () => t('labels.code'),
      value: () => state().values.code,
      onChange: (value: string) => flow.setField('code', value),
      error: () => state().fieldErrors.code,
      autoComplete: 'one-time-code',
      inputMode: 'numeric',
      maxLength: 40,
      code: true,
      autoFocus: true,
    }),
    h(Button, { busy }, () => t('actions.verify')),
    h(ResendButton, {
      resendIn: () => state().resendIn,
      busy,
      onSend: (_event: unknown) => void flow.sendCode(),
    }),
    h(LinkButton, {
      label: () => t(words.change),
      onClick: (_event: unknown) => flow.changeAddress(),
    }),
  ])
}

function addressForm(
  ui: Accessor<AuthUIValue>,
  flow: OneTimeCodeFlow,
  state: State,
  words: OneTimeCodeWording,
  props: PhoneOtpProps,
): unknown {
  const t = (key: string): string => ui().t(key)
  return h(Form, { onSubmit: (_event: unknown) => void flow.sendCode() }, [
    h(Messages, { error: () => state().error, notice: null }),
    h(Field, {
      label: () => t(words.label),
      type: words.type,
      name: words.name,
      autoComplete: words.type,
      inputMode: words.type,
      value: () => state().values.address,
      onChange: (value: string) => flow.setField('address', value),
      error: () => state().fieldErrors.address,
    }),
    h(Button, { busy: () => state().status === 'submitting' }, () => t('actions.sendCode')),
    backLink(ui, props),
  ])
}

/** What the two one-time code screens share. */
function oneTimeCodeScreen(kind: 'email' | 'phone'): (props: EmailOtpProps) => SolidElement {
  const words = oneTimeCodeWording[kind]
  const screen = (props: EmailOtpProps): SolidElement => {
    const ui = useAuthUI()
    const start = kind === 'phone' ? phoneOtpFlow : emailOtpFlow
    const flow = start(untrack(ui).client, { address: props.email })
    const state = useFlowState(flow)
    const step = createMemo(() => state().step)
    const signedIn = (): void => props.onSignedIn?.(undefined)
    useDone(step, signedIn)
    const t = (key: string): string => ui().t(key)
    return switching(() => {
      const now = step()
      if (now === 'done') return h(Card, { title: () => t('titles.done'), step: now })
      if (now === 'two-factor') {
        return h(TwoFactor, {
          challenge: untrack(state).data,
          onSignedIn: (_event: unknown) => signedIn(),
          onCancel: (_event: unknown) => flow.changeAddress(),
        })
      }
      const title = (): string => t(words.title)
      return now === 'code'
        ? h(Card, { title, subtitle: () => t(words.hint), step: now }, () =>
            codeForm(ui, flow, state, words),
          )
        : h(Card, { title, step: now }, () => addressForm(ui, flow, state, words, props))
    })
  }
  return keyed(screen, (props) => [props.email])
}

/** Sign in with a one-time code sent by email. Needs the `emailOTP` plugin. */
export const EmailOtp: (props: EmailOtpProps) => SolidElement = oneTimeCodeScreen('email')

/** Sign in with a one-time code sent by text message. Needs the `phoneNumber` plugin. */
export const PhoneOtp: (props: PhoneOtpProps) => SolidElement = oneTimeCodeScreen('phone')
