import { ssoFlow } from '@authward/ui-core'
import type { ReactNode } from 'react'
import { View } from 'react-native'
import { useAuthUI } from '../context'
import { Button, Card, Field, LinkButton, Messages, useStyles } from '../primitives'
import { useDone, useFlowInstance, useFlowState } from '../use-flow'
import type { EmailOtpProps } from './one-time-code'
import { TwoFactor } from './two-factor'

/** Settings for {@link Sso}. */
export type SsoProps = EmailOtpProps

/**
 * Single sign-on from a work email. Needs the provider's `native`, which runs the company's
 * sign-in page in the system browser and brings the person back.
 */
export function Sso(props: SsoProps): ReactNode {
  const { client, t, features, native, callbackURL, errorCallbackURL, navigate } = useAuthUI()
  const s = useStyles()
  const { email, onSignedIn } = props
  const connections = features.sso
  const { signInSso } = native
  const flow = useFlowInstance(
    () => ssoFlow(client, { callbackURL, errorCallbackURL, connections, email, signInSso }),
    [email, callbackURL, errorCallbackURL, connections],
  )
  const state = useFlowState(flow)
  useDone(state.step, onSignedIn)
  const submit = async (): Promise<void> => {
    const url = await flow.submit()
    if (url) navigate(url)
  }
  if (state.data) {
    return (
      <TwoFactor challenge={state.data} onSignedIn={onSignedIn} onCancel={() => flow.reset()} />
    )
  }
  if (state.step === 'done' || state.step === 'leaving') {
    const title = state.step === 'done' ? 'titles.done' : 'titles.redirecting'
    return <Card title={t(title)} step={state.step} />
  }
  return (
    <Card title={t('titles.sso')} subtitle={t('hints.sso')} step="form">
      <View style={s.form}>
        <Messages error={state.error} notice={null} />
        <Field
          label={t('labels.workEmail')}
          kind="email"
          value={state.values.email}
          onChange={(value) => flow.setField('email', value)}
          error={state.fieldErrors.email}
          onSubmit={() => void submit()}
        />
        <Button busy={state.status === 'submitting'} onPress={() => void submit()}>
          {t('actions.continue')}
        </Button>
        {props.onBack ? (
          <LinkButton label={t('actions.otherOptions')} onPress={props.onBack} />
        ) : null}
      </View>
    </Card>
  )
}
