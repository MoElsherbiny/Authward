import { setPasswordFlow } from '@authward/ui-core'
import { type DefineSetupFnComponent, h } from 'vue'
import { defineScreen, useAuthUI } from '../context'
import { Messages, StrengthMeter } from '../messages'
import { Button, Card, Form, PasswordField } from '../primitives'
import { useFlowState } from '../use-flow'

/** Gives someone who signed up without a password their first one. */
export const SetPassword: DefineSetupFnComponent<Record<never, never>> = defineScreen<
  Record<never, never>
>(
  () => {
    const ui = useAuthUI()
    const { client, minPasswordLength } = ui.value
    const flow = setPasswordFlow(client, { minPasswordLength })
    const state = useFlowState(flow)
    return () => {
      const { t } = ui.value
      const current = state.value
      const { values, fieldErrors } = current
      if (current.step === 'done') {
        return h(Card, { title: t('titles.passwordSet'), step: 'done' }, () =>
          h(Messages, { error: null, notice: current.notice }),
        )
      }
      const strength = flow.strength()
      const card = { title: t('titles.setPassword'), subtitle: t('hints.setPassword') }
      return h(Card, { ...card, step: 'form' }, () =>
        h(Form, { onSubmit: () => void flow.submit() }, () => [
          h(Messages, { error: current.error, notice: null }),
          h(PasswordField, {
            label: t('labels.newPassword'),
            name: 'new-password',
            autoComplete: 'new-password',
            value: values.newPassword,
            onChange: (value: string) => flow.setField('newPassword', value),
            error: fieldErrors.newPassword,
            errorValues: { min: minPasswordLength },
          }),
          values.newPassword
            ? h(StrengthMeter, { score: strength.score, label: strength.label })
            : null,
          h(PasswordField, {
            label: t('labels.confirmPassword'),
            name: 'confirm-password',
            autoComplete: 'new-password',
            value: values.confirmPassword,
            onChange: (value: string) => flow.setField('confirmPassword', value),
            error: fieldErrors.confirmPassword,
          }),
          h(Button, { busy: current.status === 'submitting' }, () => t('actions.choosePassword')),
        ]),
      )
    }
  },
  { name: 'SetPassword', settings: (_props, ui) => [ui.minPasswordLength] },
)
