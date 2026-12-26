import { setPasswordFlow } from '@authward/ui-core'
import type { ReactNode } from 'react'
import { useAuthUI } from '../context'
import { Button, Card, Form, Messages, PasswordField, StrengthMeter } from '../primitives'
import { useFlowInstance, useFlowState } from '../use-flow'

/** Gives someone who signed up without a password their first one. */
export function SetPassword(): ReactNode {
  const { client, t, minPasswordLength } = useAuthUI()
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
  return (
    <Card title={t('titles.setPassword')} subtitle={t('hints.setPassword')} step="form">
      <Form onSubmit={() => void flow.submit()}>
        <Messages error={state.error} notice={null} />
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
        <Button busy={state.status === 'submitting'}>{t('actions.choosePassword')}</Button>
      </Form>
    </Card>
  )
}
