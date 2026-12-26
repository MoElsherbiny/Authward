import { ssoFlow } from '@authward/ui-core'
import h from '@solidjs/h'
import { createMemo, type Element as SolidElement, untrack } from 'solid-js'
import { keyed, useAuthUI } from '../context'
import { Messages } from '../messages'
import { Button, backLink, Card, Field, Form } from '../primitives'
import { useFlowState } from '../use-flow'

/** Settings for {@link Sso}. */
export interface SsoProps {
  /** Fills in the email field. */
  readonly email?: string | null | undefined
  /** Shows a way back to the other ways to sign in. */
  readonly onBack?: ((event?: unknown) => void) | undefined
}

function SsoScreen(props: SsoProps): SolidElement {
  const ui = useAuthUI()
  const { client, callbackURL, errorCallbackURL, features } = untrack(ui)
  const connections = features.sso
  const flow = ssoFlow(client, {
    callbackURL,
    errorCallbackURL,
    connections,
    email: props.email,
  })
  const state = useFlowState(flow)
  const leaving = createMemo(() => state().step === 'leaving')
  const t = (key: string): string => ui().t(key)
  const submit = async (): Promise<void> => {
    const url = await flow.submit()
    if (url) untrack(ui).navigate(url)
  }
  const form = (): unknown =>
    h(Form, { onSubmit: (_event: unknown) => void submit() }, [
      h(Messages, { error: () => state().error, notice: null }),
      h(Field, {
        label: () => t('labels.workEmail'),
        type: 'email',
        name: 'email',
        autoComplete: 'email',
        inputMode: 'email',
        value: () => state().values.email,
        onChange: (value: string) => flow.setField('email', value),
        error: () => state().fieldErrors.email,
      }),
      h(Button, { busy: () => state().status === 'submitting' }, () => t('actions.continue')),
      backLink(ui, props),
    ])
  return h(
    Card,
    {
      title: () => t(leaving() ? 'titles.redirecting' : 'titles.sso'),
      subtitle: () => (leaving() ? undefined : t('hints.sso')),
      step: () => (leaving() ? 'leaving' : 'form'),
    },
    () => (leaving() ? null : form()),
  ) as unknown as SolidElement
}

/** Single sign-on: takes people to their company's sign-in page from their work email. */
export const Sso: (props: SsoProps) => SolidElement = keyed(SsoScreen, (props, ui) => [
  props.email,
  ui.callbackURL,
  ui.errorCallbackURL,
  ui.features.sso,
])
