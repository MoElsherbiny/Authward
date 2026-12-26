import { forgotPasswordFlow, resetPasswordFlow } from '@authward/ui-core'
import type { ReactNode } from 'react'
import { View } from 'react-native'
import { useAuthUI } from '../context'
import { NavLink, StrengthMeter } from '../controls'
import { Button, Card, Field, Messages, useStyles } from '../primitives'
import { useFlowInstance, useFlowState } from '../use-flow'

/** Settings for {@link ForgotPassword}. */
export interface ForgotPasswordProps {
  /** Where the emailed link opens, such as a deep link to your reset screen. */
  readonly resetURL?: string | undefined
  /** The address to start with. */
  readonly email?: string | null | undefined
}

/** Asks for a reset link. The confirmation never says whether the account exists. */
export function ForgotPassword(props: ForgotPasswordProps): ReactNode {
  const { client, t, links, ...ui } = useAuthUI()
  const s = useStyles()
  const { resetURL: callbackURL = ui.callbackURL, email } = props
  const flow = useFlowInstance(
    () => forgotPasswordFlow(client, { callbackURL, email }),
    callbackURL,
    email,
  )
  const state = useFlowState(flow)
  if (state.step === 'sent') {
    return (
      <Card title={t('titles.checkEmail')} step="sent">
        <Messages error={null} notice={state.notice} />
        <NavLink href={links.signIn} label={t('actions.back')} />
      </Card>
    )
  }
  const submit = (): void => void flow.submit()
  return (
    <Card title={t('titles.forgotPassword')} step="request">
      <View style={s.form}>
        <Messages error={state.error} notice={state.notice} />
        <Field
          label={t('labels.email')}
          kind="email"
          value={state.values.email}
          onChange={(value) => flow.setField('email', value)}
          error={state.fieldErrors.email}
          onSubmit={submit}
        />
        <Button busy={state.status === 'submitting'} onPress={submit}>
          {t('actions.resetPassword')}
        </Button>
        <NavLink href={links.signIn} label={t('actions.back')} />
      </View>
    </Card>
  )
}

/** Settings for {@link ResetPassword}. */
export interface ResetPasswordProps {
  /** The token from the reset link. */
  readonly token: string | null | undefined
}

/** Sets a new password from a reset link. */
export function ResetPassword(props: ResetPasswordProps): ReactNode {
  const { client, t, links, minPasswordLength } = useAuthUI()
  const s = useStyles()
  const flow = useFlowInstance(
    () => resetPasswordFlow(client, { token: props.token, minPasswordLength }),
    props.token,
    minPasswordLength,
  )
  const state = useFlowState(flow)
  if (state.step === 'invalid') {
    return (
      <Card title={t('titles.invalidLink')} subtitle={t('errors.linkExpired')} step="invalid">
        <NavLink href={links.forgotPassword} label={t('actions.resetPassword')} />
      </Card>
    )
  }
  if (state.step === 'done') {
    return (
      <Card title={t('titles.resetPassword')} step="done">
        <Messages error={null} notice={state.notice} />
        <NavLink href={links.signIn} label={t('actions.signIn')} />
      </Card>
    )
  }
  const strength = flow.strength()
  const submit = (): void => void flow.submit()
  return (
    <Card title={t('titles.resetPassword')} step="form">
      <View style={s.form}>
        <Messages error={state.error} notice={state.notice} />
        <Field
          label={t('labels.newPassword')}
          kind="new-password"
          value={state.values.password}
          onChange={(value) => flow.setField('password', value)}
          error={state.fieldErrors.password}
          errorValues={{ min: minPasswordLength }}
        />
        {state.values.password ? (
          <StrengthMeter score={strength.score} label={strength.label} />
        ) : null}
        <Field
          label={t('labels.confirmPassword')}
          kind="new-password"
          value={state.values.confirmPassword}
          onChange={(value) => flow.setField('confirmPassword', value)}
          error={state.fieldErrors.confirmPassword}
          onSubmit={submit}
        />
        <Button busy={state.status === 'submitting'} onPress={submit}>
          {t('actions.setPassword')}
        </Button>
      </View>
    </Card>
  )
}
