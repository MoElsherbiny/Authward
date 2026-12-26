import { setPasswordFlow } from '@authward/ui-core'
import type { ReactNode } from 'react'
import { View } from 'react-native'
import { useAuthUI } from '../context'
import { StrengthMeter } from '../controls'
import { Button, Card, Field, Messages, useStyles } from '../primitives'
import { useFlowInstance, useFlowState } from '../use-flow'

/** Gives someone who signed up without a password their first one. */
export function SetPassword(): ReactNode {
  const { client, t, minPasswordLength } = useAuthUI()
  const s = useStyles()
  const flow = useFlowInstance(
    () => setPasswordFlow(client, { minPasswordLength }),
    minPasswordLength,
  )
  const state = useFlowState(flow)
  if (state.step === 'done') {
    return (
      <Card title={t('titles.passwordSet')} step="done">
        <Messages error={null} notice={state.notice} />
      </Card>
    )
  }
  const strength = flow.strength()
  const submit = (): void => void flow.submit()
  return (
    <Card title={t('titles.setPassword')} subtitle={t('hints.setPassword')} step="form">
      <View style={s.form}>
        <Messages error={state.error} notice={null} />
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
        <Button busy={state.status === 'submitting'} onPress={submit}>
          {t('actions.choosePassword')}
        </Button>
      </View>
    </Card>
  )
}
