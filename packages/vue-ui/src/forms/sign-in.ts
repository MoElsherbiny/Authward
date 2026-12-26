import {
  type AuthUIValue,
  type FlowError,
  type OneTapSettings,
  type SignInFlow,
  type SignInMethod,
  type SignInOptionsFlow,
  signInFlow,
} from '@authward/ui-core'
import { type DefineSetupFnComponent, h, ref, type VNodeChild } from 'vue'
import { defineScreen, useAuthUI } from '../context'
import { Messages, NavLink } from '../messages'
import { Button, Card, Field, Form, PasswordField, ResendButton, Stack } from '../primitives'
import { useDone, useFlowState } from '../use-flow'
import {
  divider,
  methodButtons,
  methodScreen,
  providerButtons,
  useOneTap,
  usePasskeyAutofill,
  useSignInOptions,
} from './sign-in-options'
import { TwoFactor } from './two-factor'

/** Settings for {@link SignIn}. */
export interface SignInProps {
  /** Runs once the user is signed in, such as to navigate away. In templates: `@signed-in`. */
  readonly onSignedIn?: (() => void) | undefined
  /** Offer "trust this device" on the two-factor step. Default: when the server can. */
  readonly offerTrustDevice?: boolean | undefined
  /** The address to start with, such as `route.email`. */
  readonly email?: string | null | undefined
  /** An error to start with, such as `route.error` after a redirect. */
  readonly error?: FlowError | null | undefined
  /**
   * Shows Google One Tap while the form shows. Off by default. Give it your Google client id, the
   * same one `google()` has on the server.
   */
  readonly oneTap?: OneTapSettings | undefined
}

function passwordForm(
  ui: AuthUIValue,
  flow: SignInFlow,
  state: ReturnType<SignInFlow['get']>,
  offerPasskey: boolean,
): VNodeChild {
  const { t, links } = ui
  const { username } = ui.features
  const busy = state.status === 'submitting'
  return h(Form, { onSubmit: () => void flow.submit() }, () => [
    h(Messages, { error: state.error, notice: state.notice }),
    flow.canResend() || state.resendIn > 0
      ? h(ResendButton, {
          label: t('actions.resendVerification'),
          resendIn: state.resendIn,
          busy,
          onSend: () => void flow.resendVerification(),
        })
      : null,
    h(Field, {
      label: t(username ? 'labels.emailOrUsername' : 'labels.email'),
      type: username ? 'text' : 'email',
      name: 'email',
      autoComplete: offerPasskey ? 'username webauthn' : 'username',
      inputMode: 'email',
      value: state.values.email,
      onChange: (value: string) => flow.setField('email', value),
      error: state.fieldErrors.email,
    }),
    h(PasswordField, {
      label: t('labels.password'),
      name: 'password',
      autoComplete: 'current-password',
      value: state.values.password,
      onChange: (value: string) => flow.setField('password', value),
      error: state.fieldErrors.password,
    }),
    h('div', { class: 'ag-row' }, [
      h(NavLink, { href: links.forgotPassword, label: t('actions.forgotPassword') }),
    ]),
    h(Button, { busy }, () => t('actions.signIn')),
  ])
}

/** The first page: every way to sign in that is on. */
function chooser(
  ui: AuthUIValue,
  view: {
    readonly flow: SignInFlow
    readonly state: ReturnType<SignInFlow['get']>
    readonly options: SignInOptionsFlow
    readonly other: ReturnType<SignInOptionsFlow['get']>
    readonly offerPasskey: boolean
    readonly onPick: (method: SignInMethod) => void
  },
): VNodeChild {
  const { t, links, features } = ui
  const { flow, state, offerPasskey } = view
  const { password } = features
  const hasButtons = features.providers.length > 0 || offerPasskey
  const closed = password && !features.signUp
  return h(Card, { title: t('titles.signIn'), step: 'credentials' }, () =>
    h(Stack, null, () => [
      password ? null : h(Messages, { error: state.error, notice: state.notice }),
      providerButtons(ui, view.options, view.other, offerPasskey),
      password && hasButtons ? divider(ui) : null,
      password ? passwordForm(ui, flow, state, offerPasskey) : null,
      methodButtons(ui, view.onPick),
      closed ? null : h(NavLink, { href: links.signUp, label: t('actions.noAccount') }),
    ]),
  )
}

/**
 * Sign-in with everything the server has on: social providers, a passkey, the password, a
 * link or code by email, a code by text message and single sign-on. The two-factor step
 * follows whichever way someone picked, when their account has it on.
 */
export const SignIn: DefineSetupFnComponent<SignInProps> = defineScreen<SignInProps>(
  (props) => {
    const ui = useAuthUI()
    const { client, callbackURL, features, passkey } = ui.value
    const { email, error } = props
    const flow = signInFlow(client, { callbackURL, email, error, username: features.username })
    const state = useFlowState(flow)
    const signedIn = (): void => props.onSignedIn?.()
    const options = useSignInOptions(signedIn)
    const method = ref<SignInMethod | null>(null)
    const offerPasskey = features.passkey && passkey.signIn !== undefined
    useDone(state, signedIn)
    usePasskeyAutofill(options.flow, offerPasskey)
    useOneTap(options.flow, props.oneTap, flow)
    const restart = (): void => {
      flow.restart()
      options.flow.reset()
    }
    const back = (): void => {
      method.value = null
    }
    return () => {
      const { t } = ui.value
      const current = state.value
      const other = options.state.value
      const challenge = current.data ?? other.data
      if (challenge) {
        const { offerTrustDevice } = props
        return h(TwoFactor, {
          challenge,
          onSignedIn: signedIn,
          onCancel: restart,
          offerTrustDevice,
        })
      }
      if (current.step === 'done' || other.step === 'done')
        return h(Card, { title: t('titles.done'), step: 'done' })
      if (method.value) {
        const shared = { email: current.values.email, onBack: back, onSignedIn: signedIn }
        return methodScreen(method.value, shared)
      }
      return chooser(ui.value, {
        flow,
        state: current,
        options: options.flow,
        other,
        offerPasskey,
        onPick: (picked) => {
          method.value = picked
        },
      })
    }
  },
  {
    name: 'SignIn',
    props: ['onSignedIn', 'offerTrustDevice', 'email', 'error', 'oneTap'],
    settings: ({ email, error, oneTap }, ui) => [
      email,
      error,
      oneTap,
      ui.callbackURL,
      ui.errorCallbackURL,
      ui.features,
    ],
  },
)
