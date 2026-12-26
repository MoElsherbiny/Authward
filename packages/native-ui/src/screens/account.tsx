import { changeEmailFlow, changePasswordFlow, profileFlow } from '@authward/ui-core'
import { type ReactNode, useState } from 'react'
import { View } from 'react-native'
import { useAuthUI } from '../context'
import { Checkbox, StrengthMeter } from '../controls'
import { Button, Card, Field, Messages, useStyles } from '../primitives'
import { useFlowInstance, useFlowState } from '../use-flow'

/** Settings for {@link ProfileSettings}. */
export interface ProfileSettingsProps {
  /** The signed-in user's current name and picture link. */
  readonly user: { readonly name?: string | null; readonly image?: string | null }
}

/** Edits the user's name and picture link. Only `https` picture links are accepted. */
export function ProfileSettings(props: ProfileSettingsProps): ReactNode {
  const { client, t } = useAuthUI()
  const s = useStyles()
  const flow = useFlowInstance(
    () => profileFlow(client, props.user),
    props.user.name,
    props.user.image,
  )
  const state = useFlowState(flow)
  const submit = (): void => void flow.submit()
  return (
    <Card title={t('titles.profile')} step="profile">
      <View style={s.form}>
        <Messages error={state.error} notice={state.notice} />
        <Field
          label={t('labels.name')}
          kind="name"
          value={state.values.name}
          onChange={(value) => flow.setField('name', value)}
          error={state.fieldErrors.name}
        />
        <Field
          label={t('labels.image')}
          kind="url"
          value={state.values.image}
          onChange={(value) => flow.setField('image', value)}
          error={state.fieldErrors.image}
          onSubmit={submit}
        />
        <Button busy={state.status === 'submitting'} onPress={submit}>
          {t('actions.save')}
        </Button>
      </View>
    </Card>
  )
}

/** Changes the password. The current one is required, and every field is cleared after. */
export function ChangePassword(): ReactNode {
  const { client, t, minPasswordLength } = useAuthUI()
  const s = useStyles()
  const flow = useFlowInstance(
    () => changePasswordFlow(client, { minPasswordLength }),
    minPasswordLength,
  )
  const state = useFlowState(flow)
  const [revokeOthers, setRevokeOthers] = useState(true)
  const strength = flow.strength()
  const submit = (): void => void flow.submit({ revokeOtherSessions: revokeOthers })
  return (
    <Card title={t('titles.changePassword')} step="password">
      <View style={s.form}>
        <Messages error={state.error} notice={state.notice} />
        <Field
          label={t('labels.currentPassword')}
          kind="current-password"
          value={state.values.currentPassword}
          onChange={(value) => flow.setField('currentPassword', value)}
          error={state.fieldErrors.currentPassword}
        />
        <Field
          label={t('labels.newPassword')}
          kind="new-password"
          value={state.values.newPassword}
          onChange={(value) => flow.setField('newPassword', value)}
          error={state.fieldErrors.newPassword}
          errorValues={{ min: minPasswordLength }}
        />
        {state.values.newPassword ? (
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
        <Checkbox
          label={t('labels.revokeOthers')}
          checked={revokeOthers}
          onChange={setRevokeOthers}
        />
        <Button busy={state.status === 'submitting'} onPress={submit}>
          {t('actions.changePassword')}
        </Button>
      </View>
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
  const ui = useAuthUI()
  const { client, t } = ui
  const s = useStyles()
  const { requirePassword, callbackURL = ui.callbackURL } = props
  const flow = useFlowInstance(
    () => changeEmailFlow(client, { requirePassword, callbackURL }),
    requirePassword,
    callbackURL,
  )
  const state = useFlowState(flow)
  const submit = (): void => void flow.submit()
  if (state.step === 'sent') {
    return (
      <Card title={t('titles.checkEmail')} step="sent">
        <Messages error={null} notice={state.notice} />
      </Card>
    )
  }
  return (
    <Card title={t('titles.changeEmail')} step="form">
      <View style={s.form}>
        <Messages error={state.error} notice={null} />
        <Field
          label={t('labels.newEmail')}
          kind="email"
          value={state.values.newEmail}
          onChange={(value) => flow.setField('newEmail', value)}
          error={state.fieldErrors.newEmail}
          onSubmit={props.requirePassword ? undefined : submit}
        />
        {props.requirePassword ? (
          <Field
            label={t('labels.password')}
            kind="current-password"
            value={state.values.password}
            onChange={(value) => flow.setField('password', value)}
            error={state.fieldErrors.password}
            onSubmit={submit}
          />
        ) : null}
        <Button busy={state.status === 'submitting'} onPress={submit}>
          {t('actions.changeEmail')}
        </Button>
      </View>
    </Card>
  )
}
