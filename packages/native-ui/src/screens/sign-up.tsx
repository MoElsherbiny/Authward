import { type SignInMethod, type SignUpFlow, signUpFlow } from '@authward/ui-core'
import { type ReactNode, useState } from 'react'
import { View } from 'react-native'
import { useAuthUI } from '../context'
import { NavLink, StrengthMeter } from '../controls'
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

/** Settings for {@link SignUp}. */
export interface SignUpProps {
  readonly onSignedIn?: (() => void) | undefined
  /** Ask for the password twice. Default `true`. */
  readonly confirmPassword?: boolean | undefined
  /** The address to start with, such as `route.email`. */
  readonly email?: string | null | undefined
}

function SignUpForm(props: { readonly flow: SignUpFlow; readonly confirm: boolean }): ReactNode {
  const { t, features, minPasswordLength } = useAuthUI()
  const s = useStyles()
  const { flow, confirm } = props
  const state = useFlowState(flow)
  const strength = flow.strength()
  const submit = (): void => void flow.submit()
  return (
    <View style={s.form}>
      <Messages error={state.error} notice={state.notice} />
      <Field
        label={t('labels.name')}
        kind="name"
        value={state.values.name}
        onChange={(value) => flow.setField('name', value)}
        error={state.fieldErrors.name}
      />
      {features.username ? (
        <Field
          label={t('labels.username')}
          kind="text"
          value={state.values.username}
          onChange={(value) => flow.setField('username', value)}
          error={state.fieldErrors.username}
        />
      ) : null}
      <Field
        label={t('labels.email')}
        kind="email"
        value={state.values.email}
        onChange={(value) => flow.setField('email', value)}
        error={state.fieldErrors.email}
      />
      <Field
        label={t('labels.password')}
        kind="new-password"
        value={state.values.password}
        onChange={(value) => flow.setField('password', value)}
        error={state.fieldErrors.password}
        errorValues={{ min: minPasswordLength }}
        onSubmit={confirm ? undefined : submit}
      />
      {state.values.password ? (
        <StrengthMeter score={strength.score} label={strength.label} />
      ) : null}
      {confirm ? (
        <Field
          label={t('labels.confirmPassword')}
          kind="new-password"
          value={state.values.confirmPassword}
          onChange={(value) => flow.setField('confirmPassword', value)}
          error={state.fieldErrors.confirmPassword}
          onSubmit={submit}
        />
      ) : null}
      <Button busy={state.status === 'submitting'} onPress={submit}>
        {t('actions.signUp')}
      </Button>
    </View>
  )
}

/** The steps that only say something, with what they say. */
const TITLES: Readonly<Record<string, string>> = {
  'signed-up': 'titles.signIn',
  done: 'titles.done',
}

function CheckEmail(props: { readonly flow: SignUpFlow }): ReactNode {
  const { t, links } = useAuthUI()
  const s = useStyles()
  const state = useFlowState(props.flow)
  return (
    <Card title={t('titles.checkEmail')} step="check-email">
      <View style={s.form}>
        <Messages error={state.error} notice={state.notice} />
        <ResendButton
          resendIn={state.resendIn}
          busy={state.status === 'submitting'}
          onSend={() => void props.flow.resend()}
        />
        <NavLink href={links.signIn} label={t('actions.signIn')} />
      </View>
    </Card>
  )
}

/** Sign-up with a provider, with a password and a strength meter, or by email or phone. */
export function SignUp(props: SignUpProps): ReactNode {
  const ui = useAuthUI()
  const { client, t, links, callbackURL, minPasswordLength, features } = ui
  const s = useStyles()
  const { email, onSignedIn } = props
  const { username } = features
  const confirmPassword = props.confirmPassword ?? true
  const flow = useFlowInstance(
    () => signUpFlow(client, { callbackURL, minPasswordLength, confirmPassword, email, username }),
    [callbackURL, minPasswordLength, confirmPassword, email, username],
  )
  const options = useFlowInstance(() => optionsFlow(ui), features.providers)
  const state = useFlowState(flow)
  const other = useFlowState(options)
  const [method, setMethod] = useState<SignInMethod | null>(null)
  const done = state.step === 'done' || other.step === 'done'
  useDone(done ? 'done' : 'open', onSignedIn)
  if (other.data) {
    return (
      <TwoFactor challenge={other.data} onSignedIn={onSignedIn} onCancel={() => options.reset()} />
    )
  }
  const title = TITLES[done ? 'done' : state.step]
  if (title) {
    return (
      <Card title={t(title)} step={done ? 'done' : state.step}>
        <NavLink href={links.signIn} label={t('actions.signIn')} />
      </Card>
    )
  }
  if (state.step === 'check-email') {
    return <CheckEmail flow={flow} />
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
  const withForm = features.password && features.signUp
  return (
    <Card title={t('titles.signUp')} step="form">
      <View style={s.form}>
        <ProviderButtons flow={options} offerPasskey={false} />
        {withForm && features.providers.length > 0 ? <Divider /> : null}
        {withForm ? <SignUpForm flow={flow} confirm={confirmPassword} /> : null}
        <MethodButtons onPick={setMethod} />
        <NavLink href={links.signIn} label={t('actions.haveAccount')} />
      </View>
    </Card>
  )
}
