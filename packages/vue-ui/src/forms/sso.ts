import { ssoFlow } from '@authward/ui-core'
import { type DefineSetupFnComponent, h } from 'vue'
import { defineScreen, useAuthUI } from '../context'
import { Messages } from '../messages'
import { Button, Card, Field, Form, LinkButton } from '../primitives'
import { useFlowState } from '../use-flow'

/** Settings for {@link Sso}. */
export interface SsoProps {
  /** Fills in the email field. */
  readonly email?: string | null | undefined
  /** Shows a way back to the other ways to sign in. */
  readonly onBack?: (() => void) | undefined
}

/** Single sign-on: takes people to their company's sign-in page from their work email. */
export const Sso: DefineSetupFnComponent<SsoProps> = defineScreen<SsoProps>(
  (props) => {
    const ui = useAuthUI()
    const { client, callbackURL, errorCallbackURL, features } = ui.value
    const connections = features.sso
    const flow = ssoFlow(client, {
      callbackURL,
      errorCallbackURL,
      connections,
      email: props.email,
    })
    const state = useFlowState(flow)
    const submit = async (): Promise<void> => {
      const url = await flow.submit()
      if (url) ui.value.navigate(url)
    }
    return () => {
      const { t } = ui.value
      const current = state.value
      if (current.step === 'leaving')
        return h(Card, { title: t('titles.redirecting'), step: 'leaving' })
      return h(Card, { title: t('titles.sso'), subtitle: t('hints.sso'), step: 'form' }, () =>
        h(Form, { onSubmit: () => void submit() }, () => [
          h(Messages, { error: current.error, notice: null }),
          h(Field, {
            label: t('labels.workEmail'),
            type: 'email',
            name: 'email',
            autoComplete: 'email',
            inputMode: 'email',
            value: current.values.email,
            onChange: (value: string) => flow.setField('email', value),
            error: current.fieldErrors.email,
          }),
          h(Button, { busy: current.status === 'submitting' }, () => t('actions.continue')),
          props.onBack
            ? h(LinkButton, {
                label: t('actions.otherOptions'),
                onClick: () => props.onBack?.(),
              })
            : null,
        ]),
      )
    }
  },
  {
    name: 'Sso',
    props: ['email', 'onBack'],
    settings: ({ email }, ui) => [email, ui.callbackURL, ui.errorCallbackURL, ui.features.sso],
  },
)
