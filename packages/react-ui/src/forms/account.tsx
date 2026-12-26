import { changeEmailFlow, changePasswordFlow, profileFlow } from '@authward/ui-core'
import { type ReactNode, useState } from 'react'
import { useAuthUI } from '../context'
import { Button, Card, Field, Form, Messages, PasswordField, StrengthMeter } from '../primitives'
import { useFlowInstance, useFlowState } from '../use-flow'

/** Settings for {@link ProfileSettings}. */
export interface ProfileSettingsProps {
  /** The signed-in user's current name and picture link. */
  readonly user: { readonly name?: string | null; readonly image?: string | null }
}

/** Edits the user's name and picture link. Only `https` picture links are accepted. */
export function ProfileSettings(props: ProfileSettingsProps): ReactNode {
  const { client, t } = useAuthUI()
  const flow = useFlowInstance(
    () => profileFlow(client, props.user),
    props.user.name,
    props.user.image,
  )
  const state = useFlowState(flow)
  return (
    <Card title={t('titles.profile')} step="profile">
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
        <Field
          label={t('labels.image')}
          name="image"
          autoComplete="photo"
          inputMode="text"
          value={state.values.image}
          onChange={(value) => flow.setField('image', value)}
          error={state.fieldErrors.image}
        />
        <Button busy={state.status === 'submitting'}>{t('actions.save')}</Button>
      </Form>
    </Card>
  )
}

/** Changes the password. The current one is required, and every field is cleared after. */
export function ChangePassword(): ReactNode {
  const { client, t, minPasswordLength } = useAuthUI()
  const flow = useFlowInstance(
    () => changePasswordFlow(client, { minPasswordLength }),
    minPasswordLength,
  )
  const state = useFlowState(flow)
  const [revokeOthers, setRevokeOthers] = useState(true)
  const strength = flow.strength()
  return (
    <Card title={t('titles.changePassword')} step="password">
      <Form onSubmit={() => void flow.submit({ revokeOtherSessions: revokeOthers })}>
        <Messages error={state.error} notice={state.notice} />
        <PasswordField
          label={t('labels.currentPassword')}
          name="current-password"
          autoComplete="current-password"
          value={state.values.currentPassword}
          onChange={(value) => flow.setField('currentPassword', value)}
          error={state.fieldErrors.currentPassword}
        />
        <PasswordField
          label={t('labels.newPassword')}
          name="new-password"
          autoComplete="new-password"
          value={state.values.newPassword}
          onChange={(value) => flow.setField('newPassword', value)}
          error={state.fieldErrors.newPassword}
          errorValues={{ min: minPasswordLength }}
        />
        {state.values.newPassword ? (
          <StrengthMeter score={strength.score} label={strength.label} />
        ) : null}
        <PasswordField
          label={t('labels.confirmPassword')}
          name="confirm-password"
          autoComplete="new-password"
          value={state.values.confirmPassword}
          onChange={(value) => flow.setField('confirmPassword', value)}
          error={state.fieldErrors.confirmPassword}
        />
        <label className="ag-check">
          <input
            type="checkbox"
            checked={revokeOthers}
            onChange={(event) => setRevokeOthers(event.target.checked)}
          />
          {t('labels.revokeOthers')}
        </label>
        <Button busy={state.status === 'submitting'}>{t('actions.changePassword')}</Button>
      </Form>
    </Card>
  )
}

/** Settings for {@link ChangeEmail}. */
export interface ChangeEmailProps {
  /** Ask for the current password, when the server requires it. */
  readonly requirePassword?: boolean | undefined
  /** Where the confirmation link lands. Default: the provider's `callbackURL`. */
  readonly callbackURL?: string | undefined
}

/**
 * Starts an email change. The confirmation reads the same whether or not the new
 * address is free, so the screen can't be used to find out who has an account.
 */
export function ChangeEmail(props: ChangeEmailProps): ReactNode {
  const { client, t, callbackURL } = useAuthUI()
  const { requirePassword } = props
  const back = props.callbackURL ?? callbackURL
  const flow = useFlowInstance(
    () => changeEmailFlow(client, { requirePassword, callbackURL: back }),
    requirePassword,
    back,
  )
  const state = useFlowState(flow)
  if (state.step === 'sent') {
    return (
      <Card title={t('titles.checkEmail')} step="sent">
        <Messages error={null} notice={state.notice} />
      </Card>
    )
  }
  return (
    <Card title={t('titles.changeEmail')} step="form">
      <Form onSubmit={() => void flow.submit()}>
        <Messages error={state.error} notice={null} />
        <Field
          label={t('labels.newEmail')}
          type="email"
          name="email"
          autoComplete="email"
          inputMode="email"
          value={state.values.newEmail}
          onChange={(value) => flow.setField('newEmail', value)}
          error={state.fieldErrors.newEmail}
        />
        {props.requirePassword ? (
          <PasswordField
            label={t('labels.password')}
            name="password"
            autoComplete="current-password"
            value={state.values.password}
            onChange={(value) => flow.setField('password', value)}
            error={state.fieldErrors.password}
          />
        ) : null}
        <Button busy={state.status === 'submitting'}>{t('actions.changeEmail')}</Button>
      </Form>
    </Card>
  )
}
