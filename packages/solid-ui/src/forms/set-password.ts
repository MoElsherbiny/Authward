import { setPasswordFlow } from '@authward/ui-core'
import h from '@solidjs/h'
import { createMemo, type Element as SolidElement, untrack } from 'solid-js'
import { keyed, useAuthUI } from '../context'
import { Messages, strengthFor } from '../messages'
import { Button, Card, Form, PasswordField } from '../primitives'
import { useFlowState } from '../use-flow'

function SetPasswordScreen(): SolidElement {
  const ui = useAuthUI()
  const { client, minPasswordLength } = untrack(ui)
  const flow = setPasswordFlow(client, { minPasswordLength })
  const state = useFlowState(flow)
  const done = createMemo(() => state().step === 'done')
  const t = (key: string): string => ui().t(key)
  const form = (): unknown =>
    h(Form, { onSubmit: (_event: unknown) => void flow.submit() }, [
      h(Messages, { error: () => state().error, notice: null }),
      h(PasswordField, {
        label: () => t('labels.newPassword'),
        name: 'new-password',
        autoComplete: 'new-password',
        value: () => state().values.newPassword,
        onChange: (value: string) => flow.setField('newPassword', value),
        error: () => state().fieldErrors.newPassword,
        errorValues: { min: minPasswordLength },
      }),
      strengthFor(() => state().values.newPassword),
      h(PasswordField, {
        label: () => t('labels.confirmPassword'),
        name: 'confirm-password',
        autoComplete: 'new-password',
        value: () => state().values.confirmPassword,
        onChange: (value: string) => flow.setField('confirmPassword', value),
        error: () => state().fieldErrors.confirmPassword,
      }),
      h(Button, { busy: () => state().status === 'submitting' }, () => t('actions.choosePassword')),
    ])
  return h(
    Card,
    {
      title: () => t(done() ? 'titles.passwordSet' : 'titles.setPassword'),
      subtitle: () => (done() ? undefined : t('hints.setPassword')),
      step: () => (done() ? 'done' : 'form'),
    },
    () => (done() ? h(Messages, { error: null, notice: () => state().notice }) : form()),
  ) as unknown as SolidElement
}

/** Gives someone who signed up without a password their first one. */
export const SetPassword: (props: Record<never, never>) => SolidElement = keyed(
  SetPasswordScreen,
  (_props, ui) => [ui.minPasswordLength],
)
