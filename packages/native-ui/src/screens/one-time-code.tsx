import {
  emailOtpFlow,
  type OneTimeCodeFlow,
  type OneTimeCodeWording,
  oneTimeCodeWording,
  phoneOtpFlow,
} from '@authward/ui-core'
import type { ReactNode } from 'react'
import { View } from 'react-native'
import { useAuthUI } from '../context'
import { Button, Card, Field, LinkButton, Messages, ResendButton, useStyles } from '../primitives'
import { useDone, useFlowInstance, useFlowState } from '../use-flow'
import { TwoFactor } from './two-factor'

/** Settings for {@link PhoneOtp}. */
export interface PhoneOtpProps {
  /** Runs once the user is signed in, such as to navigate away. */
  readonly onSignedIn?: (() => void) | undefined
  /** Shows a way back to the other ways to sign in. */
  readonly onBack?: (() => void) | undefined
}

/** Settings for {@link EmailOtp}. */
export interface EmailOtpProps extends PhoneOtpProps {
  /** Fills in the email field. */
  readonly email?: string | null | undefined
}

function CodeStep(props: {
  readonly flow: OneTimeCodeFlow
  readonly words: OneTimeCodeWording
}): ReactNode {
  const { t } = useAuthUI()
  const s = useStyles()
  const { flow, words } = props
  const state = useFlowState(flow)
  const busy = state.status === 'submitting'
  const verify = (): void => void flow.verify()
  return (
    <Card title={t(words.title)} subtitle={t(words.hint)} step="code">
      <View style={s.form}>
        <Messages error={state.error} notice={state.notice} />
        <Field
          label={t('labels.code')}
          kind="code"
          numeric
          value={state.values.code}
          onChange={(value) => flow.setField('code', value)}
          error={state.fieldErrors.code}
          onSubmit={verify}
          autoFocus
        />
        <Button busy={busy} onPress={verify}>
          {t('actions.verify')}
        </Button>
        <ResendButton resendIn={state.resendIn} busy={busy} onSend={() => void flow.sendCode()} />
        <LinkButton label={t(words.change)} onPress={flow.changeAddress} />
      </View>
    </Card>
  )
}

function OneTimeCode(
  props: PhoneOtpProps & { readonly flow: OneTimeCodeFlow; readonly words: OneTimeCodeWording },
): ReactNode {
  const { t } = useAuthUI()
  const s = useStyles()
  const { flow, words, onSignedIn } = props
  const state = useFlowState(flow)
  useDone(state.step, onSignedIn)
  if (state.step === 'done') return <Card title={t('titles.done')} step="done" />
  if (state.step === 'code') return <CodeStep flow={flow} words={words} />
  if (state.step === 'two-factor' && state.data) {
    return (
      <TwoFactor challenge={state.data} onSignedIn={onSignedIn} onCancel={flow.changeAddress} />
    )
  }
  const send = (): void => void flow.sendCode()
  return (
    <Card title={t(words.title)} step="address">
      <View style={s.form}>
        <Messages error={state.error} notice={null} />
        <Field
          label={t(words.label)}
          kind={words.type === 'tel' ? 'phone' : 'email'}
          value={state.values.address}
          onChange={(value) => flow.setField('address', value)}
          error={state.fieldErrors.address}
          onSubmit={send}
        />
        <Button busy={state.status === 'submitting'} onPress={send}>
          {t('actions.sendCode')}
        </Button>
        {props.onBack ? (
          <LinkButton label={t('actions.otherOptions')} onPress={props.onBack} />
        ) : null}
      </View>
    </Card>
  )
}

/** Sign in with a one-time code sent by email. Needs the `emailOTP` plugin. */
export function EmailOtp(props: EmailOtpProps): ReactNode {
  const { client } = useAuthUI()
  const { email, ...rest } = props
  const flow = useFlowInstance(() => emailOtpFlow(client, { address: email }), email)
  return <OneTimeCode {...rest} flow={flow} words={oneTimeCodeWording.email} />
}

/** Sign in with a one-time code sent by text message. Needs the `phoneNumber` plugin. */
export function PhoneOtp(props: PhoneOtpProps): ReactNode {
  const { client } = useAuthUI()
  const flow = useFlowInstance(() => phoneOtpFlow(client))
  return <OneTimeCode {...props} flow={flow} words={oneTimeCodeWording.phone} />
}
