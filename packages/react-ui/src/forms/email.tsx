import { type EmailLinkFlow, magicLinkFlow, verifyEmailFlow } from '@authward/ui-core'
import type { ReactNode } from 'react'
import { useAuthUI } from '../context'
import { Button, Card, Field, Form, LinkButton, Messages, ResendButton } from '../primitives'
import { useFlowInstance, useFlowState } from '../use-flow'

/** Settings for {@link MagicLink} and {@link VerifyEmail}. */
export interface EmailProps {
  /** Fills in the email field, such as the address a sign-in just used. */
  readonly email?: string | null | undefined
  /** Shows a way back to the other ways to sign in. */
  readonly onBack?: (() => void) | undefined
}

function EmailLink(props: {
  readonly flow: EmailLinkFlow
  readonly title: string
  readonly action: string
  readonly onBack: (() => void) | undefined
}): ReactNode {
  const { t } = useAuthUI()
  const { flow } = props
  const state = useFlowState(flow)
  const sent = state.step === 'sent'
  const busy = state.status === 'submitting'
  return (
    <Card title={sent ? t('titles.checkEmail') : props.title} step={state.step}>
      <Form onSubmit={() => void flow.submit()}>
        <Messages error={state.error} notice={state.notice} />
        <Field
          label={t('labels.email')}
          type="email"
          name="email"
          autoComplete="email"
          inputMode="email"
          value={state.values.email}
          onChange={(value) => flow.setField('email', value)}
          error={state.fieldErrors.email}
        />
        {sent ? (
          <ResendButton resendIn={state.resendIn} busy={busy} onSend={() => void flow.submit()} />
        ) : (
          <Button busy={busy}>{props.action}</Button>
        )}
        {props.onBack ? (
          <LinkButton label={t('actions.otherOptions')} onClick={props.onBack} />
        ) : null}
      </Form>
    </Card>
  )
}

/** Sign in with a link sent by email. Needs the `magicLink` plugin. */
export function MagicLink(props: EmailProps): ReactNode {
  const { client, t, callbackURL, errorCallbackURL } = useAuthUI()
  const { email } = props
  const flow = useFlowInstance(
    () => magicLinkFlow(client, { callbackURL, errorCallbackURL, email }),
    callbackURL,
    errorCallbackURL,
    email,
  )
  return (
    <EmailLink
      flow={flow}
      title={t('titles.magicLink')}
      action={t('actions.sendLink')}
      onBack={props.onBack}
    />
  )
}

/** Sends the verification email again, such as after a sign-in said `EMAIL_NOT_VERIFIED`. */
export function VerifyEmail(props: EmailProps): ReactNode {
  const { client, t, callbackURL } = useAuthUI()
  const { email } = props
  const flow = useFlowInstance(
    () => verifyEmailFlow(client, { callbackURL, email }),
    callbackURL,
    email,
  )
  return (
    <EmailLink
      flow={flow}
      title={t('actions.verifyEmail')}
      action={t('actions.sendLink')}
      onBack={props.onBack}
    />
  )
}
