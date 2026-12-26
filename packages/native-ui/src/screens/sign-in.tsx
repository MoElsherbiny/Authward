import { type FlowError, type SignInFlow, type SignInMethod, signInFlow } from '@authward/ui-core'
import { type ReactNode, useState } from 'react'
import { View } from 'react-native'
import { useAuthUI } from '../context'
import { NavLink } from '../controls'
import { Button, Card, Field, Messages, ResendButton, useStyles } from '../primitives'
import { useDone, useFlowInstance, useFlowState } from '../use-flow'
import {
  Divider,
  MethodButtons,
  MethodScreen,
  optionsFlow,
  ProviderButtons,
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
}

function PasswordForm(props: { readonly flow: SignInFlow }): ReactNode {
  const { t, links, features } = useAuthUI()
  const s = useStyles()
  const { flow } = props
  const state = useFlowState(flow)
  const busy = state.status === 'submitting'
  const submit = (): void => void flow.submit()
  const { username } = features
  return (
    <View style={s.form}>
      <Messages error={state.error} notice={state.notice} />
      {state.resendIn > 0 || flow.canResend() ? (
        <ResendButton
          label={t('actions.resendVerification')}
          resendIn={state.resendIn}
          busy={busy}
          onSend={() => void flow.resendVerification()}
        />
      ) : null}
      <Field
        label={t(username ? 'labels.emailOrUsername' : 'labels.email')}
        kind={username ? 'username' : 'email'}
        value={state.values.email}
        onChange={(value) => flow.setField('email', value)}
        error={state.fieldErrors.email}
      />
      <Field
        label={t('labels.password')}
        kind="current-password"
        value={state.values.password}
        onChange={(value) => flow.setField('password', value)}
        error={state.fieldErrors.password}
        onSubmit={submit}
      />
      <View style={s.row}>
        <NavLink href={links.forgotPassword} label={t('actions.forgotPassword')} />
      </View>
      <Button busy={busy} onPress={submit}>
        {t('actions.signIn')}
      </Button>
    </View>
  )
}

/**
 * Sign-in with everything the server has on and this app can finish: social providers, a
 * passkey, the password, a link or code by email, a code by text message and single sign-on.
 * The two-factor step follows whichever way someone picked, when their account has it on.
 */
export function SignIn(props: SignInProps): ReactNode {
  const ui = useAuthUI()
  const { client, t, links, features, callbackURL } = ui
  const s = useStyles()
  const { email, error, onSignedIn } = props
  const { username, password } = features
  const flow = useFlowInstance(
    () => signInFlow(client, { callbackURL, email, error, username }),
    email,
    error,
    callbackURL,
    username,
  )
  const options = useFlowInstance(() => optionsFlow(ui), features.providers)
  const state = useFlowState(flow)
  const other = useFlowState(options)
  const [method, setMethod] = useState<SignInMethod | null>(null)
  const done = state.step === 'done' || other.step === 'done'
  useDone(done ? 'done' : 'open', onSignedIn)
  const challenge = state.data ?? other.data
  if (challenge) {
    const restart = (): void => {
      flow.restart()
      options.reset()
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
  if (done) return <Card title={t('titles.done')} step="done" />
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
  const offerPasskey = features.passkey && ui.passkey.signIn !== undefined
  const hasButtons = features.providers.length > 0 || offerPasskey
  return (
    <Card title={t('titles.signIn')} step="credentials">
      <View style={s.form}>
        {password ? null : <Messages error={state.error} notice={state.notice} />}
        <ProviderButtons flow={options} offerPasskey={offerPasskey} />
        {password && hasButtons ? <Divider /> : null}
        {password ? <PasswordForm flow={flow} /> : null}
        <MethodButtons onPick={setMethod} />
        {password && !features.signUp ? null : (
          <NavLink href={links.signUp} label={t('actions.noAccount')} />
        )}
      </View>
    </Card>
  )
}
