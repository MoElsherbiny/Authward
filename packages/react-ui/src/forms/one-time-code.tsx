import {
  emailOtpFlow,
  type OneTimeCodeFlow,
  oneTimeCodeWording,
  phoneOtpFlow,
} from '@authward/ui-core'
import type { ReactNode } from 'react'
import { useAuthUI } from '../context'
import { Button, Card, Field, Form, LinkButton, Messages, ResendButton } from '../primitives'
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

function OneTimeCode(
  props: PhoneOtpProps & { readonly flow: OneTimeCodeFlow; readonly phone: boolean },
): ReactNode {
  const { t } = useAuthUI()
  const { flow, phone, onSignedIn } = props
  const state = useFlowState(flow)
  useDone(state.step, onSignedIn)
  const words = oneTimeCodeWording[phone ? 'phone' : 'email']
  const title = t(words.title)
  const busy = state.status === 'submitting'
  if (state.step === 'done') return <Card title={t('titles.done')} step="done" />
  if (state.step === 'two-factor' && state.data) {
    return (
      <TwoFactor challenge={state.data} onSignedIn={onSignedIn} onCancel={flow.changeAddress} />
    )
  }
  if (state.step === 'code') {
    return (
      <Card title={title} subtitle={t(words.hint)} step="code">
        <Form onSubmit={() => void flow.verify()}>
          <Messages error={state.error} notice={state.notice} />
          <Field
            label={t('labels.code')}
            value={state.values.code}
            onChange={(value) => flow.setField('code', value)}
            error={state.fieldErrors.code}
            autoComplete="one-time-code"
            inputMode="numeric"
            maxLength={40}
            code
            autoFocus
          />
          <Button busy={busy}>{t('actions.verify')}</Button>
          <ResendButton resendIn={state.resendIn} busy={busy} onSend={() => void flow.sendCode()} />
          <LinkButton label={t(words.change)} onClick={flow.changeAddress} />
        </Form>
      </Card>
    )
  }
  return (
    <Card title={title} step="address">
      <Form onSubmit={() => void flow.sendCode()}>
        <Messages error={state.error} notice={null} />
        <Field
          label={t(words.label)}
          type={words.type}
          name={words.name}
          autoComplete={words.type}
          inputMode={words.type}
          value={state.values.address}
          onChange={(value) => flow.setField('address', value)}
          error={state.fieldErrors.address}
        />
        <Button busy={busy}>{t('actions.sendCode')}</Button>
        {props.onBack ? (
          <LinkButton label={t('actions.otherOptions')} onClick={props.onBack} />
        ) : null}
      </Form>
    </Card>
  )
}

/** Sign in with a one-time code sent by email. Needs the `emailOTP` plugin. */
export function EmailOtp(props: EmailOtpProps): ReactNode {
  const { client } = useAuthUI()
  const flow = useFlowInstance(() => emailOtpFlow(client, { address: props.email }), props.email)
  return (
    <OneTimeCode flow={flow} phone={false} onSignedIn={props.onSignedIn} onBack={props.onBack} />
  )
}

/** Sign in with a one-time code sent by text message. Needs the `phoneNumber` plugin. */
export function PhoneOtp(props: PhoneOtpProps): ReactNode {
  const { client } = useAuthUI()
  const flow = useFlowInstance(() => phoneOtpFlow(client))
  return <OneTimeCode flow={flow} phone onSignedIn={props.onSignedIn} onBack={props.onBack} />
}
