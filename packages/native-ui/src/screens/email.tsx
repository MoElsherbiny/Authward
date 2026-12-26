import { type EmailLinkFlow, magicLinkFlow, verifyEmailFlow } from '@authward/ui-core'
import type { ReactNode } from 'react'
import { View } from 'react-native'
import { useAuthUI } from '../context'
import { Button, Card, Field, LinkButton, Messages, ResendButton, useStyles } from '../primitives'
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
  readonly onBack?: (() => void) | undefined
}): ReactNode {
  const { t } = useAuthUI()
  const s = useStyles()
  const { flow } = props
  const state = useFlowState(flow)
  const sent = state.step === 'sent'
  const busy = state.status === 'submitting'
  const submit = (): void => void flow.submit()
  return (
    <Card title={sent ? t('titles.checkEmail') : props.title} step={state.step}>
      <View style={s.form}>
        <Messages error={state.error} notice={state.notice} />
        <Field
          label={t('labels.email')}
          kind="email"
          value={state.values.email}
          onChange={(value) => flow.setField('email', value)}
          error={state.fieldErrors.email}
          onSubmit={submit}
        />
        {sent ? (
          <ResendButton resendIn={state.resendIn} busy={busy} onSend={submit} />
        ) : (
          <Button busy={busy} onPress={submit}>
            {t('actions.sendLink')}
          </Button>
        )}
        {props.onBack ? (
          <LinkButton label={t('actions.otherOptions')} onPress={props.onBack} />
        ) : null}
      </View>
    </Card>
  )
}

/**
 * Sign in with a link sent by email. Needs the `magicLink` plugin, and the provider's `native`
 * for a link that opens the app: hand that link to `authClient.expo.handleLink`.
 */
export function MagicLink(props: EmailProps): ReactNode {
  const { client, t, callbackURL, errorCallbackURL, native } = useAuthUI()
  const { email } = props
  const { signInMagicLink } = native
  const flow = useFlowInstance(
    () => magicLinkFlow(client, { callbackURL, errorCallbackURL, email, signInMagicLink }),
    [email, callbackURL, errorCallbackURL],
  )
  return <EmailLink flow={flow} title={t('titles.magicLink')} onBack={props.onBack} />
}

/** Sends the verification email again, such as after a sign-in said `EMAIL_NOT_VERIFIED`. */
export function VerifyEmail(props: EmailProps): ReactNode {
  const { client, t, callbackURL } = useAuthUI()
  const { email } = props
  const flow = useFlowInstance(
    () => verifyEmailFlow(client, { callbackURL, email }),
    email,
    callbackURL,
  )
  return <EmailLink flow={flow} title={t('actions.verifyEmail')} onBack={props.onBack} />
}
