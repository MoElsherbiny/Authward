import {
  type AuthUIValue,
  type FlowError,
  type OneTapSettings,
  type SignInFlow,
  type SignInMethod,
  signInFlow,
} from '@authward/ui-core'
import h from '@solidjs/h'
import {
  type Accessor,
  createMemo,
  createSignal,
  type Element as SolidElement,
  untrack,
} from 'solid-js'
import { keyed, switching, useAuthUI } from '../context'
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
  /** Runs once the user is signed in, such as to navigate away. Through `h`, give it an argument. */
  readonly onSignedIn?: ((event?: unknown) => void) | undefined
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

type State = Accessor<ReturnType<SignInFlow['get']>>

function passwordForm(
  ui: Accessor<AuthUIValue>,
  flow: SignInFlow,
  state: State,
  offerPasskey: boolean,
): unknown {
  const t = (key: string): string => ui().t(key)
  const { username } = untrack(ui).features
  const busy = (): boolean => state().status === 'submitting'
  const canResend = createMemo(() => state().resendIn > 0 || flow.canResend())
  return h(Form, { onSubmit: (_event: unknown) => void flow.submit() }, [
    h(Messages, { error: () => state().error, notice: () => state().notice }),
    () =>
      canResend()
        ? h(ResendButton, {
            label: () => t('actions.resendVerification'),
            resendIn: () => state().resendIn,
            busy,
            onSend: (_event: unknown) => void flow.resendVerification(),
          })
        : null,
    h(Field, {
      label: () => t(username ? 'labels.emailOrUsername' : 'labels.email'),
      type: username ? 'text' : 'email',
      name: 'email',
      autoComplete: offerPasskey ? 'username webauthn' : 'username',
      inputMode: 'email',
      value: () => state().values.email,
      onChange: (value: string) => flow.setField('email', value),
      error: () => state().fieldErrors.email,
    }),
    h(PasswordField, {
      label: () => t('labels.password'),
      name: 'password',
      autoComplete: 'current-password',
      value: () => state().values.password,
      onChange: (value: string) => flow.setField('password', value),
      error: () => state().fieldErrors.password,
    }),
    h(
      'div',
      { class: 'ag-row' },
      h(NavLink, {
        href: () => ui().links.forgotPassword,
        label: () => t('actions.forgotPassword'),
      }),
    ),
    h(Button, { busy }, () => t('actions.signIn')),
  ])
}

function SignInScreen(props: SignInProps): SolidElement {
  const ui = useAuthUI()
  const { client, callbackURL, features, passkey } = untrack(ui)
  const { email, error, oneTap } = props
  const flow = signInFlow(client, { callbackURL, email, error, username: features.username })
  const state = useFlowState(flow)
  const step = createMemo(() => state().step)
  const signedIn = (): void => props.onSignedIn?.(undefined)
  const options = useSignInOptions(signedIn)
  const [method, setMethod] = createSignal<SignInMethod | null>(null)
  const offerPasskey = features.passkey && passkey.signIn !== undefined
  useDone(step, signedIn)
  usePasskeyAutofill(options.flow, offerPasskey)
  useOneTap(options.flow, oneTap, flow)
  const challenge = createMemo(() => state().data ?? options.state().data)
  const done = createMemo(() => step() === 'done' || options.state().step === 'done')
  const t = (key: string): string => ui().t(key)
  const restart = (): void => {
    flow.restart()
    options.flow.reset()
  }
  const { password } = features
  const hasButtons = features.providers.length > 0 || offerPasskey
  const closed = password && !features.signUp
  const chooser = (): unknown =>
    h(Card, { title: () => t('titles.signIn'), step: 'credentials' }, () =>
      h(Stack, {}, [
        password ? null : h(Messages, { error: () => state().error, notice: () => state().notice }),
        providerButtons(ui, options, offerPasskey),
        password && hasButtons ? divider(ui) : null,
        password ? passwordForm(ui, flow, state, offerPasskey) : null,
        methodButtons(ui, setMethod),
        closed
          ? null
          : h(NavLink, { href: () => ui().links.signUp, label: () => t('actions.noAccount') }),
      ]),
    )
  return switching(() => {
    const second = challenge()
    if (second) {
      return h(TwoFactor, {
        challenge: second,
        onSignedIn: (_event: unknown) => signedIn(),
        onCancel: (_event: unknown) => restart(),
        offerTrustDevice: props.offerTrustDevice,
      })
    }
    if (done()) return h(Card, { title: () => t('titles.done'), step: 'done' })
    const picked = method()
    if (!picked) return chooser()
    const typed = untrack(state).values.email
    return methodScreen(picked, { email: typed, back: () => setMethod(null), signedIn })
  })
}

/**
 * Sign-in with everything the server has on: social providers, a passkey, the password, a
 * link or code by email, a code by text message and single sign-on. The two-factor step
 * follows whichever way someone picked, when their account has it on.
 */
export const SignIn: (props: SignInProps) => SolidElement = keyed(SignInScreen, (props, ui) => [
  props.email,
  props.error,
  props.oneTap,
  ui.callbackURL,
  ui.errorCallbackURL,
  ui.features,
])
