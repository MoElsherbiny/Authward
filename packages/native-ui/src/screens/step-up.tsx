import { canConfirmPassword, confirmPasswordFlow, stepUpFlow } from '@authward/ui-core'
import { type ReactNode, useSyncExternalStore } from 'react'
import { KeyboardAvoidingView, Modal, Platform, View } from 'react-native'
import { useAuthUI } from '../context'
import { NavLink } from '../controls'
import { Button, Card, Field, Messages, ResendButton, useStyles } from '../primitives'
import { useDone, useFlowInstance, useFlowState } from '../use-flow'

/** Settings for {@link StepUp}. */
export interface StepUpProps {
  /** Runs once the person confirmed it's them. */
  readonly onConfirmed: () => void
  readonly onCancel: () => void
}

/**
 * Asks for the second factor again before a sensitive change. `AuthUIProvider` shows it by
 * itself when the server wants a confirmation, so place it only on a screen of your own.
 */
export function StepUp(props: StepUpProps): ReactNode {
  const { client, t, features, passkey } = useAuthUI()
  const s = useStyles()
  const flow = useFlowInstance(() => stepUpFlow(client, { passkey: passkey.signIn }))
  const state = useFlowState(flow)
  useDone(state.step, props.onConfirmed)
  const busy = state.status === 'submitting'
  const submit = (): void => void flow.submit()
  return (
    <Card title={t('titles.stepUp')} subtitle={t('hints.stepUp')} step="step-up">
      <View style={s.form}>
        <Messages error={state.error} notice={state.notice} />
        <Field
          label={t('labels.code')}
          kind="code"
          value={state.values.code}
          onChange={(value) => flow.setField('code', value)}
          error={state.fieldErrors.code}
          onSubmit={submit}
          autoFocus
        />
        <Button busy={busy} onPress={submit}>
          {t('actions.confirm')}
        </Button>
        <ResendButton
          label={t('actions.sendEmailCode')}
          resendIn={state.resendIn}
          busy={busy}
          onSend={() => void flow.sendCode('email-otp')}
        />
        {features.phoneCode ? (
          <ResendButton
            label={t('actions.sendTextCode')}
            resendIn={state.resendIn}
            busy={busy}
            onSend={() => void flow.sendCode('sms')}
          />
        ) : null}
        {features.passkey && passkey.signIn ? (
          <Button variant="secondary" disabled={busy} onPress={() => void flow.passkey()}>
            {t('actions.usePasskey')}
          </Button>
        ) : null}
        <Button variant="secondary" onPress={props.onCancel}>
          {t('actions.cancel')}
        </Button>
      </View>
    </Card>
  )
}

/** Asks for the password again, with a link to sign in some other way. */
function ConfirmPassword(props: StepUpProps): ReactNode {
  const { client, t, links } = useAuthUI()
  const s = useStyles()
  const flow = useFlowInstance(() => confirmPasswordFlow(client))
  const state = useFlowState(flow)
  useDone(state.step, props.onConfirmed)
  const submit = (): void => void flow.submit()
  return (
    <Card title={t('titles.stepUp')} subtitle={t('hints.confirmPassword')} step="confirm-password">
      <View style={s.form}>
        <Messages error={state.error} notice={null} />
        <Field
          label={t('labels.password')}
          kind="current-password"
          autoFocus
          value={state.values.password}
          onChange={(value) => flow.setField('password', value)}
          error={state.fieldErrors.password}
          onSubmit={submit}
        />
        <Button busy={state.status === 'submitting'} onPress={submit}>
          {t('actions.confirm')}
        </Button>
        <NavLink href={links.reauthenticate ?? links.signIn} label={t('actions.signIn')} />
        <Button variant="secondary" onPress={props.onCancel}>
          {t('actions.cancel')}
        </Button>
      </View>
    </Card>
  )
}

/** Says that the last sign-in is too old, with a link to sign in again and come back. */
function Reauthenticate(props: { readonly onCancel: () => void }): ReactNode {
  const { t, links } = useAuthUI()
  const s = useStyles()
  return (
    <Card title={t('titles.reauthenticate')} subtitle={t('hints.reauthenticate')} step="sign-in">
      <View style={s.form}>
        <NavLink href={links.reauthenticate ?? links.signIn} label={t('actions.signIn')} />
        <Button variant="secondary" onPress={props.onCancel}>
          {t('actions.cancel')}
        </Button>
      </View>
    </Card>
  )
}

/** The prompt the provider shows while a call waits for a confirmation. */
export function StepUpPrompt(): ReactNode {
  const { stepUp, t, features } = useAuthUI()
  const s = useStyles()
  const { need, confirmed, cancel } = stepUp
  const wanted = useSyncExternalStore(need.subscribe, need.get, () => null)
  if (!wanted) return null
  const signIn = wanted === 'sign-in' && !canConfirmPassword(features)
  const Confirm = wanted === 'code' ? StepUp : ConfirmPassword
  return (
    <Modal
      transparent
      animationType="fade"
      onRequestClose={cancel}
      aria-label={t(signIn ? 'titles.reauthenticate' : 'titles.stepUp')}
    >
      <KeyboardAvoidingView
        style={s.backdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        {signIn ? (
          <Reauthenticate onCancel={cancel} />
        ) : (
          <Confirm onConfirmed={confirmed} onCancel={cancel} />
        )}
      </KeyboardAvoidingView>
    </Modal>
  )
}
