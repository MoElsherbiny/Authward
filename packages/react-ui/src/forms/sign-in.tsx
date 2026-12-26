import {
  type FlowError,
  type OneTapSettings,
  type SignInFlow,
  type SignInMethod,
  signInFlow,
} from '@authward/ui-core'
import { type ReactNode, useState } from 'react'
import { useAuthUI } from '../context'
import {
  Button,
  Card,
  Field,
  Form,
  Messages,
  NavLink,
  PasswordField,
  ResendButton,
  Stack,
} from '../primitives'
import { useDone, useFlowInstance, useFlowState } from '../use-flow'
import {
  Divider,
  MethodButtons,
  MethodScreen,
  ProviderButtons,
  useOneTap,
  usePasskeyAutofill,
  useSignInOptions,
} from './sign-in-options'
import { TwoFactor } from './two-factor'

/** Settings for {@link SignIn}. */
export interface SignInProps {
  /** Runs once the user is signed in, such as to navigate away. */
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

function PasswordForm(props: {
  readonly flow: SignInFlow
  readonly offerPasskey: boolean
}): ReactNode {
  const { t, links, features } = useAuthUI()
  const { flow } = props
  const state = useFlowState(flow)
  const busy = state.status === 'submitting'
  const { username } = features
  return (
    <Form onSubmit={() => void flow.submit()}>
      <Messages error={state.error} notice={state.notice} />
      {flow.canResend() || state.resendIn > 0 ? (
        <ResendButton
          label={t('actions.resendVerification')}
          resendIn={state.resendIn}
          busy={busy}
          onSend={() => void flow.resendVerification()}
        />
      ) : null}
      <Field
        label={t(username ? 'labels.emailOrUsername' : 'labels.email')}
        type={username ? 'text' : 'email'}
        name="email"
        autoComplete={props.offerPasskey ? 'username webauthn' : 'username'}
        inputMode="email"
        value={state.values.email}
        onChange={(value) => flow.setField('email', value)}
        error={state.fieldErrors.email}
      />
      <PasswordField
        label={t('labels.password')}
        name="password"
        autoComplete="current-password"
        value={state.values.password}
        onChange={(value) => flow.setField('password', value)}
        error={state.fieldErrors.password}
      />
      <div className="ag-row">
        <NavLink href={links.forgotPassword} label={t('actions.forgotPassword')} />
      </div>
      <Button busy={busy}>{t('actions.signIn')}</Button>
    </Form>
  )
}

/**
 * Sign-in with everything the server has on: social providers, a passkey, the password, a
 * link or code by email, a code by text message and single sign-on. The two-factor step
 * follows whichever way someone picked, when their account has it on.
 */
export function SignIn(props: SignInProps): ReactNode {
  const { client, t, links, callbackURL, features, passkey } = useAuthUI()
  const { onSignedIn, email, error } = props
  const flow = useFlowInstance(
    () => signInFlow(client, { callbackURL, email, error, username: features.username }),
    callbackURL,
    email,
    error,
    features.username,
  )
  const state = useFlowState(flow)
  const options = useSignInOptions(onSignedIn)
  const [method, setMethod] = useState<SignInMethod | null>(null)
  const offerPasskey = features.passkey && passkey.signIn !== undefined
  useDone(state.step, onSignedIn)
  usePasskeyAutofill(options.flow, offerPasskey)
  useOneTap(options.flow, props.oneTap, flow)

  const challenge = state.data ?? options.state.data
  if (challenge) {
    const restart = (): void => {
      flow.restart()
      options.flow.reset()
    }
    return (
      <TwoFactor
        challenge={challenge}
        onSignedIn={onSignedIn}
        onCancel={restart}
        offerTrustDevice={props.offerTrustDevice}
      />
    )
  }
  if (state.step === 'done' || options.state.step === 'done') {
    return <Card title={t('titles.done')} step="done" />
  }
  if (method) {
    return (
      <MethodScreen
        method={method}
        email={state.values.email}
        onBack={() => setMethod(null)}
        onSignedIn={onSignedIn}
      />
    )
  }
  const hasButtons = features.providers.length > 0 || offerPasskey
  return (
    <Card title={t('titles.signIn')} step="credentials">
      <Stack>
        {features.password ? null : <Messages error={state.error} notice={state.notice} />}
        <ProviderButtons flow={options.flow} offerPasskey={offerPasskey} />
        {features.password && hasButtons ? <Divider /> : null}
        {features.password ? <PasswordForm flow={flow} offerPasskey={offerPasskey} /> : null}
        <MethodButtons onPick={setMethod} />
        {features.password && !features.signUp ? null : (
          <NavLink href={links.signUp} label={t('actions.noAccount')} />
        )}
      </Stack>
    </Card>
  )
}
