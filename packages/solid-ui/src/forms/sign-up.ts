import { type AuthUIValue, type SignInMethod, type SignUpFlow, signUpFlow } from '@authward/ui-core'
import h from '@solidjs/h'
import {
  type Accessor,
  createMemo,
  createSignal,
  type Element as SolidElement,
  untrack,
} from 'solid-js'
import { keyed, switching, useAuthUI } from '../context'
import { Messages, NavLink, strengthFor } from '../messages'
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
  readonly onSignedIn?: ((event?: unknown) => void) | undefined
  /** Ask for the password twice. Default `true`. */
  readonly confirmPassword?: boolean | undefined
  /** The address to start with, such as `route.email`. */
  readonly email?: string | null | undefined
}

type State = ReturnType<SignUpFlow['get']>

function form(
  ui: Accessor<AuthUIValue>,
  flow: SignUpFlow,
  state: Accessor<State>,
  confirm: boolean,
): unknown {
  const t = (key: string): string => ui().t(key)
  const { minPasswordLength: min, features } = untrack(ui)
  return h(Form, { onSubmit: (_event: unknown) => void flow.submit() }, [
    h(Messages, { error: () => state().error, notice: () => state().notice }),
    h(Field, {
      label: () => t('labels.name'),
      name: 'name',
      autoComplete: 'name',
      value: () => state().values.name,
      onChange: (value: string) => flow.setField('name', value),
      error: () => state().fieldErrors.name,
    }),
    features.username
      ? h(Field, {
          label: () => t('labels.username'),
          name: 'username',
          autoComplete: 'off',
          value: () => state().values.username,
          onChange: (value: string) => flow.setField('username', value),
          error: () => state().fieldErrors.username,
        })
      : null,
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
    h(PasswordField, {
      label: () => t('labels.password'),
      name: 'new-password',
      autoComplete: 'new-password',
      value: () => state().values.password,
      onChange: (value: string) => flow.setField('password', value),
      error: () => state().fieldErrors.password,
      errorValues: { min },
    }),
    strengthFor(() => state().values.password),
    confirm
      ? h(PasswordField, {
          label: () => t('labels.confirmPassword'),
          name: 'confirm-password',
          autoComplete: 'new-password',
          value: () => state().values.confirmPassword,
          onChange: (value: string) => flow.setField('confirmPassword', value),
          error: () => state().fieldErrors.confirmPassword,
        })
      : null,
    h(Button, { busy: () => state().status === 'submitting' }, () => t('actions.signUp')),
  ])
}

const TITLES: Readonly<Record<string, string>> = {
  'check-email': 'titles.checkEmail',
  'signed-up': 'titles.signIn',
  done: 'titles.done',
}

function SignUpScreen(props: SignUpProps): SolidElement {
  const ui = useAuthUI()
  const { client, callbackURL, minPasswordLength, features } = untrack(ui)
  const confirm = props.confirmPassword ?? true
  const flow = signUpFlow(client, {
    callbackURL,
    minPasswordLength,
    confirmPassword: confirm,
    email: props.email,
    username: features.username,
  })
  const state = useFlowState(flow)
  const step = createMemo(() => state().step)
  const signedIn = (): void => props.onSignedIn?.(undefined)
  const options = useSignInOptions(signedIn)
  const [method, setMethod] = createSignal<SignInMethod | null>(null)
  useDone(step, signedIn)
  const challenge = createMemo(() => options.state().data)
  const t = (key: string): string => ui().t(key)
  const signInLink = (label: string): unknown =>
    h(NavLink, { href: () => ui().links.signIn, label: () => t(label) })
  const checkEmail = (): unknown =>
    h(Stack, {}, [
      h(Messages, { error: () => state().error, notice: () => state().notice }),
      h(ResendButton, {
        resendIn: () => state().resendIn,
        busy: () => state().status === 'submitting',
        onSend: (_event: unknown) => void flow.resend(),
      }),
      signInLink('actions.signIn'),
    ])
  const withForm = features.password && features.signUp
  const chooser = (): unknown =>
    h(Card, { title: () => t('titles.signUp'), step: 'form' }, () =>
      h(Stack, {}, [
        providerButtons(ui, options, false),
        withForm && features.providers.length > 0 ? divider(ui) : null,
        withForm ? form(ui, flow, state, confirm) : null,
        methodButtons(ui, setMethod),
        signInLink('actions.haveAccount'),
      ]),
    )
  return switching(() => {
    const second = challenge()
    if (second) {
      return h(TwoFactor, {
        challenge: second,
        onSignedIn: (_event: unknown) => signedIn(),
        onCancel: (_event: unknown) => options.flow.reset(),
      })
    }
    const now = step()
    const title = TITLES[now]
    if (title) {
      return h(Card, { title: () => t(title), step: now }, () =>
        now === 'check-email' ? checkEmail() : signInLink('actions.signIn'),
      )
    }
    const picked = method()
    if (!picked) return chooser()
    const typed = untrack(state).values.email
    return methodScreen(picked, { email: typed, back: () => setMethod(null), signedIn })
  })
}

/** Sign-up with a provider, with a password and a strength meter, or by email or phone. */
export const SignUp: (props: SignUpProps) => SolidElement = keyed(SignUpScreen, (props, ui) => [
  props.confirmPassword,
  props.email,
  ui.callbackURL,
  ui.errorCallbackURL,
  ui.minPasswordLength,
  ui.features,
])
