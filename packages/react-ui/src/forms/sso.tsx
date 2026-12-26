import { ssoFlow } from '@authward/ui-core'
import type { ReactNode } from 'react'
import { useAuthUI } from '../context'
import { Button, Card, Field, Form, LinkButton, Messages } from '../primitives'
import { useFlowInstance, useFlowState } from '../use-flow'

/** Settings for {@link Sso}. */
export interface SsoProps {
  /** Fills in the email field. */
  readonly email?: string | null | undefined
  /** Shows a way back to the other ways to sign in. */
  readonly onBack?: (() => void) | undefined
}

/** Single sign-on: takes people to their company's sign-in page from their work email. */
export function Sso(props: SsoProps): ReactNode {
  const { client, t, callbackURL, errorCallbackURL, features, navigate } = useAuthUI()
  const { email } = props
  const connections = features.sso
  const flow = useFlowInstance(
    () => ssoFlow(client, { callbackURL, errorCallbackURL, connections, email }),
    callbackURL,
    errorCallbackURL,
    connections,
    email,
  )
  const state = useFlowState(flow)
  const submit = async (): Promise<void> => {
    const url = await flow.submit()
    if (url) navigate(url)
  }
  if (state.step === 'leaving') return <Card title={t('titles.redirecting')} step="leaving" />
  return (
    <Card title={t('titles.sso')} subtitle={t('hints.sso')} step="form">
      <Form onSubmit={() => void submit()}>
        <Messages error={state.error} notice={null} />
        <Field
          label={t('labels.workEmail')}
          type="email"
          name="email"
          autoComplete="email"
          inputMode="email"
          value={state.values.email}
          onChange={(value) => flow.setField('email', value)}
          error={state.fieldErrors.email}
        />
        <Button busy={state.status === 'submitting'}>{t('actions.continue')}</Button>
        {props.onBack ? (
          <LinkButton label={t('actions.otherOptions')} onClick={props.onBack} />
        ) : null}
      </Form>
    </Card>
  )
}
