import { type AuthUIValue, type SignInMethod, type SignUpFlow, signUpFlow } from '@authward/ui-core'
import { type DefineSetupFnComponent, h, ref, type VNodeChild } from 'vue'
import { defineScreen, useAuthUI } from '../context'
import { Messages, NavLink, StrengthMeter } from '../messages'
import { Button, Card, Field, Form, PasswordField, ResendButton, Stack } from '../primitives'
import { useDone, useFlowState } from '../use-flow'
import {
  divider,
  methodButtons,
  methodScreen,
  providerButtons,
  useSignInOptions,
} from './sign-in-options'
import { TwoFactor } from './two-factor'

/** Settings for {@link SignUp}. */
export interface SignUpProps {
  readonly onSignedIn?: (() => void) | undefined
  /** Ask for the password twice. Default `true`. */
  readonly confirmPassword?: boolean | undefined
  /** The address to start with, such as `route.email`. */
  readonly email?: string | null | undefined
}

function signUpForm(
  ui: AuthUIValue,
  flow: SignUpFlow,
  state: ReturnType<SignUpFlow['get']>,
  confirm: boolean,
): VNodeChild {
  const { t, features, minPasswordLength } = ui
  const { values, fieldErrors } = state
  const strength = flow.strength()
  return h(Form, { onSubmit: () => void flow.submit() }, () => [
    h(Messages, { error: state.error, notice: state.notice }),
    h(Field, {
      label: t('labels.name'),
      name: 'name',
      autoComplete: 'name',
      value: values.name,
      onChange: (value: string) => flow.setField('name', value),
      error: fieldErrors.name,
    }),
    features.username
      ? h(Field, {
          label: t('labels.username'),
          name: 'username',
          autoComplete: 'off',
          value: values.username,
          onChange: (value: string) => flow.setField('username', value),
          error: fieldErrors.username,
        })
      : null,
    h(Field, {
      label: t('labels.email'),
      type: 'email',
      name: 'email',
      autoComplete: 'email',
      inputMode: 'email',
      value: values.email,
      onChange: (value: string) => flow.setField('email', value),
      error: fieldErrors.email,
    }),
    h(PasswordField, {
      label: t('labels.password'),
      name: 'new-password',
      autoComplete: 'new-password',
      value: values.password,
      onChange: (value: string) => flow.setField('password', value),
      error: fieldErrors.password,
      errorValues: { min: minPasswordLength },
    }),
    values.password ? h(StrengthMeter, { score: strength.score, label: strength.label }) : null,
    confirm
      ? h(PasswordField, {
          label: t('labels.confirmPassword'),
          name: 'confirm-password',
          autoComplete: 'new-password',
          value: values.confirmPassword,
          onChange: (value: string) => flow.setField('confirmPassword', value),
          error: fieldErrors.confirmPassword,
        })
      : null,
    h(Button, { busy: state.status === 'submitting' }, () => t('actions.signUp')),
  ])
}

/** Sign-up with a provider, with a password and a strength meter, or by email or phone. */
export const SignUp: DefineSetupFnComponent<SignUpProps> = defineScreen<SignUpProps>(
  (props) => {
    const ui = useAuthUI()
    const { client, callbackURL, minPasswordLength, features } = ui.value
    const confirm = props.confirmPassword ?? true
    const flow = signUpFlow(client, {
      callbackURL,
      minPasswordLength,
      confirmPassword: confirm,
      email: props.email,
      username: features.username,
    })
    const state = useFlowState(flow)
    const signedIn = (): void => props.onSignedIn?.()
    const options = useSignInOptions(signedIn)
    const method = ref<SignInMethod | null>(null)
    useDone(state, signedIn)
    const back = (): void => {
      method.value = null
    }
    return () => {
      const { t, links } = ui.value
      const current = state.value
      const { step } = current
      const challenge = options.state.value.data
      if (challenge) {
        const onCancel = (): void => options.flow.reset()
        return h(TwoFactor, { challenge, onSignedIn: signedIn, onCancel })
      }
      const signIn = (): VNodeChild =>
        h(NavLink, { href: links.signIn, label: t('actions.signIn') })
      if (step === 'check-email') {
        return h(Card, { title: t('titles.checkEmail'), step }, () =>
          h(Stack, null, () => [
            h(Messages, { error: current.error, notice: current.notice }),
            h(ResendButton, {
              resendIn: current.resendIn,
              busy: current.status === 'submitting',
              onSend: () => void flow.resend(),
            }),
            signIn(),
          ]),
        )
      }
      if (step === 'done' || step === 'signed-up') {
        const title = t(step === 'done' ? 'titles.done' : 'titles.signIn')
        return h(Card, { title, step }, signIn)
      }
      if (method.value) {
        const shared = { email: current.values.email, onBack: back, onSignedIn: signedIn }
        return methodScreen(method.value, shared)
      }
      const form = features.password && features.signUp
      return h(Card, { title: t('titles.signUp'), step: 'form' }, () =>
        h(Stack, null, () => [
          providerButtons(ui.value, options.flow, options.state.value, false),
          form && features.providers.length > 0 ? divider(ui.value) : null,
          form ? signUpForm(ui.value, flow, current, confirm) : null,
          methodButtons(ui.value, (picked) => {
            method.value = picked
          }),
          h(NavLink, { href: links.signIn, label: t('actions.haveAccount') }),
        ]),
      )
    }
  },
  {
    name: 'SignUp',
    props: ['onSignedIn', 'confirmPassword', 'email'],
    settings: ({ confirmPassword, email }, ui) => [
      confirmPassword,
      email,
      ui.callbackURL,
      ui.errorCallbackURL,
      ui.minPasswordLength,
      ui.features,
    ],
  },
)
