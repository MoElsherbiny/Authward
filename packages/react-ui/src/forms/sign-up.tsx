import { type SignInMethod, type SignUpFlow, signUpFlow } from '@authward/ui-core'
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
  StrengthMeter,
} from '../primitives'
import { useDone, useFlowInstance, useFlowState } from '../use-flow'
import {
  Divider,
  MethodButtons,
  MethodScreen,
  ProviderButtons,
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

function SignUpForm(props: { readonly flow: SignUpFlow; readonly confirm: boolean }): ReactNode {
  const { t, features, minPasswordLength } = useAuthUI()
  const { flow } = props
  const state = useFlowState(flow)
  const strength = flow.strength()
  return (
    <Form onSubmit={() => void flow.submit()}>
      <Messages error={state.error} notice={state.notice} />
      <Field
        label={t('labels.name')}
        name="name"
        autoComplete="name"
        value={state.values.name}
        onChange={(value) => flow.setField('name', value)}
        error={state.fieldErrors.name}
      />
      {features.username ? (
        <Field
          label={t('labels.username')}
          name="username"
          autoComplete="off"
          value={state.values.username}
          onChange={(value) => flow.setField('username', value)}
          error={state.fieldErrors.username}
        />
      ) : null}
      <Field
        label={t('labels.email')}
        type="email"
        name="email"
        autoComplete="email"
        inputMode="email"
        value={state.values.email}
        onChange={(value) => flow.setField('email', value)}
        error={state.fieldErrors.email}
      />
      <PasswordField
        label={t('labels.password')}
        name="new-password"
        autoComplete="new-password"
        value={state.values.password}
        onChange={(value) => flow.setField('password', value)}
        error={state.fieldErrors.password}
        errorValues={{ min: minPasswordLength }}
      />
      {state.values.password ? (
        <StrengthMeter score={strength.score} label={strength.label} />
      ) : null}
      {props.confirm ? (
        <PasswordField
          label={t('labels.confirmPassword')}
          name="confirm-password"
          autoComplete="new-password"
          value={state.values.confirmPassword}
          onChange={(value) => flow.setField('confirmPassword', value)}
          error={state.fieldErrors.confirmPassword}
        />
      ) : null}
      <Button busy={state.status === 'submitting'}>{t('actions.signUp')}</Button>
    </Form>
  )
}

/** Sign-up with a provider, with a password and a strength meter, or by email or phone. */
export function SignUp(props: SignUpProps): ReactNode {
  const { client, t, links, callbackURL, minPasswordLength, features } = useAuthUI()
  const { onSignedIn, email } = props
  const confirm = props.confirmPassword ?? true
  const { username } = features
  const flow = useFlowInstance(
    () =>
      signUpFlow(client, {
        callbackURL,
        minPasswordLength,
        confirmPassword: confirm,
        email,
        username,
      }),
    callbackURL,
    minPasswordLength,
    confirm,
    email,
    username,
  )
  const state = useFlowState(flow)
  const options = useSignInOptions(onSignedIn)
  const [method, setMethod] = useState<SignInMethod | null>(null)
  useDone(state.step, onSignedIn)
  if (options.state.data) {
    return (
      <TwoFactor
        challenge={options.state.data}
        onSignedIn={onSignedIn}
        onCancel={() => options.flow.reset()}
      />
    )
  }
  if (state.step === 'check-email') {
    return (
      <Card title={t('titles.checkEmail')} step="check-email">
        <Stack>
          <Messages error={state.error} notice={state.notice} />
          <ResendButton
            resendIn={state.resendIn}
            busy={state.status === 'submitting'}
            onSend={() => void flow.resend()}
          />
          <NavLink href={links.signIn} label={t('actions.signIn')} />
        </Stack>
      </Card>
    )
  }
  if (state.step === 'done' || state.step === 'signed-up') {
    return (
      <Card title={t(state.step === 'done' ? 'titles.done' : 'titles.signIn')} step={state.step}>
        <NavLink href={links.signIn} label={t('actions.signIn')} />
      </Card>
    )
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
  const form = features.password && features.signUp
  return (
    <Card title={t('titles.signUp')} step="form">
      <Stack>
        <ProviderButtons flow={options.flow} offerPasskey={false} />
        {form && features.providers.length > 0 ? <Divider /> : null}
        {form ? <SignUpForm flow={flow} confirm={confirm} /> : null}
        <MethodButtons onPick={setMethod} />
        <NavLink href={links.signIn} label={t('actions.haveAccount')} />
      </Stack>
    </Card>
  )
}
